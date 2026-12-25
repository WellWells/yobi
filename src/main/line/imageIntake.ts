import { t } from '../i18n';
import type { BotImageCommands, ImageReply, ImageSource } from '../botChat/imageCommands';
import { isBotImageRequest } from '../botChat/imageCommands';
import { isStopLine, stopReaches } from '../botChat/commands';
import type { LineTextEvent } from './events';
import type { LineClient } from './client';
import { lineMenuMessage } from './flowMenu';
import type { LineDispatcherDeps } from './dispatcher';

interface Original {
  source: ImageSource;
  until: number;
}
interface Album {
  items: Map<number, LineTextEvent>;
  timer: ReturnType<typeof setTimeout>;
}

export class LineImageIntake {
  private readonly originals = new Map<string, Original>();
  private readonly albums = new Map<string, Album>();
  private readonly reports = new WeakMap<LineTextEvent, ImageReply[]>();

  constructor(
    private readonly deps: LineDispatcherDeps,
    private readonly binding: (chat: string) => string | null,
    private readonly relay: (chat: string, files: readonly string[], signal?: AbortSignal) => Promise<void>,
  ) {}

  clear(): void {
    this.originals.clear();
    for (const entry of this.albums.values()) clearTimeout(entry.timer);
    this.albums.clear();
  }

  private scope(event: LineTextEvent): string {
    return JSON.stringify([event.chatId, this.binding(event.chatId)]);
  }

  private key(event: LineTextEvent): string {
    return JSON.stringify([this.scope(event), event.userId, '']);
  }

  private dropAlbums(stop: LineTextEvent): void {
    for (const [id, album] of this.albums) {
      if (JSON.parse(id)[0] !== this.key(stop)) continue;
      if ([...album.items.values()].every((item) => (item.sentAt ?? 0) > stopReaches(stop))) continue;
      clearTimeout(album.timer);
      this.albums.delete(id);
    }
  }

  private source(client: LineClient, event: LineTextEvent, scope: string): ImageSource {
    return {
      sizeBytes: event.lineImageSize,
      load: async () => {
        if (this.deps.getClient() !== client || !client.downloadImage || this.scope(event) !== scope || !event.lineImageId) {
          throw new Error('LINE client or binding changed');
        }
        return client.downloadImage(event.lineImageId);
      },
    };
  }

  private remember(key: string, source: ImageSource): void {
    if (this.originals.size >= 256) this.originals.delete(this.originals.keys().next().value!);
    const until = Date.now() + 5 * 60_000;
    this.originals.set(key, { source, until });
    const timer = setTimeout(() => {
      if (this.originals.get(key)?.until === until) this.originals.delete(key);
    }, 5 * 60_000);
    timer.unref?.();
  }

  private async album(key: string, event: LineTextEvent, dispatch: (event: LineTextEvent) => Promise<void>): Promise<void> {
    const set = event.lineImageSet!;
    if (set.total < 2 || set.total > 10 || set.index < 1 || set.index > set.total) return dispatch(event);
    const id = JSON.stringify([key, set.id]);
    let album = this.albums.get(id);
    if (!album) {
      if (this.albums.size >= 128) return;
      const timer = setTimeout(() => {
        void this.flushAlbum(id, dispatch).catch(() => this.deps.onLog('[line] image album failed'));
      }, 2_000);
      timer.unref?.();
      album = { items: new Map(), timer };
      this.albums.set(id, album);
    }
    album.items.set(set.index, event);
    if (album.items.size === set.total) await this.flushAlbum(id, dispatch);
  }

  private async flushAlbum(id: string, dispatch: (event: LineTextEvent) => Promise<void>): Promise<void> {
    const album = this.albums.get(id);
    if (!album) return;
    clearTimeout(album.timer);
    this.albums.delete(id);
    const events = [...album.items.entries()].sort(([a], [b]) => a - b).map(([, event]) => event);
    const first = events[0];
    if (!first || first.imageScope !== this.scope(first)) return;
    await dispatch({ ...first, imageSources: events.flatMap((event) => event.imageSources ?? []) });
  }

  async route(
    event: LineTextEvent, images: BotImageCommands, dispatch: (event: LineTextEvent) => Promise<void>,
  ): Promise<void> {
    const stop = isStopLine(event.text);
    if (stop) this.dropAlbums(event);
    if (stop || event.text.trim() === '/new') return dispatch({ ...event, imageScope: this.scope(event) });
    if (!event.lineImageId && !isBotImageRequest(event.text)) return dispatch(event);
    const { userId, chatId, chatKind, lineImageId, quotedImageId } = event;
    if (event.redelivered || this.deps.isBlocked?.(userId)) return;
    if (!this.deps.isPairedUser(userId) || (chatKind !== 'user' && this.deps.isGroupPending?.(chatId))) {
      if (!lineImageId) await dispatch(event);
      return;
    }
    const client = this.deps.getClient();
    if (!client || !event.replyToken) return;
    const imageScope = this.scope(event);
    const key = this.key(event);
    const imageUnavailable = !this.binding(chatId) || !client.downloadImage;
    if (lineImageId && imageUnavailable) return;
    const prepared = { ...event, imageScope, imageUnavailable };
    if (!lineImageId) {
      if (quotedImageId) {
        const quoted = this.originals.get(JSON.stringify([key, quotedImageId]));
        if (quoted && quoted.until > Date.now()) prepared.imageSources = [quoted.source];
        else prepared.imageMissing = true;
      }
      return dispatch(prepared);
    }
    const source = this.source(client, event, imageScope);
    if (this.deps.imageToolsEnabled?.() !== false) this.remember(JSON.stringify([key, lineImageId]), source);
    if (!images.expects(key)) return;
    prepared.mentionsBot = true;
    prepared.imageSources = [source];
    if (event.lineImageSet) return this.album(key, prepared, dispatch);
    await dispatch(prepared);
  }

  async record(event: LineTextEvent, result: ImageReply): Promise<void> {
    let text = result.text;
    if (result.files?.length) {
      if (!this.binding(event.chatId) || event.imageScope !== this.scope(event)) {
        text = t(this.deps.getStrings(), 'flow.error.lineImageFileUnavailable');
      } else {
        await this.relay(event.chatId, result.files, result.signal);
        text = `${text}\n${t(this.deps.getStrings(), 'bot.chat.image.relayed')}`;
      }
    }
    const reports = this.reports.get(event) ?? [];
    reports.push({ text, buttons: result.buttons, undelivered: result.undelivered, signal: result.signal });
    this.reports.set(event, reports);
  }

  async reply(event: LineTextEvent): Promise<void> {
    const reports = this.reports.get(event)?.filter((report) => !report.signal?.aborted);
    const client = this.deps.getClient();
    if (!reports?.length) return;
    this.reports.delete(event);
    if (!client || !event.replyToken) {
      for (const report of reports) report.undelivered?.();
      return;
    }
    const text = reports.map((report) => report.text).join('\n');
    const buttons = reports[0].buttons;
    try {
      if (buttons?.length) await client.replyFlex(event.replyToken, lineMenuMessage({ text, buttons, altText: text }));
      else await client.replyText(event.replyToken, text);
    } catch {
      this.deps.onLog('[line] the image result reply token was refused');
      for (const report of reports) report.undelivered?.();
    }
  }
}
