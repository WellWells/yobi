import { BOT_MEDIA_MAX_BYTES } from '../botChat/attachmentPlan';
import { botMediaTempDir, safeLocalFileName } from '../botChat/mediaTemp';
import { isRunnableName } from '../executableFiles';
import { chatMessagesAfter, latestMessageMark, type MessageMark, type WatchedMessage } from '../line/ownMessages';
import type { LineReader } from '../line/reader';
import type { MessageDownloadRequest } from '../line/lineMessageDownload';
import type { DownloadResult } from '../line/lineMediaRows';
import { messageChatMatches } from '../../shared/flowMessageTrigger';
import type { IncomingChatMessage } from '../flow/messageTriggers';
import { isLineError } from '../line/errors';
import { MAX_LIMIT } from '../line/schema';
import { lineSendsSettled, sentThroughLine } from '../line/sentMessages';
import { lineSelfTargets } from './targets';
import { isYobiReply } from './text';
import { LineSelfWatcher, type LineSelfStore } from './watcher';

const RESOLVE_AGAIN_MS = 60_000;
export const RETRY_FIRST_MS = 60_000;
export const RETRY_MAX_MS = 5 * 60_000;
const TOKENS_KEPT_MS = 10 * 60_000;

const MEDIA_EXT: Readonly<Record<string, string>> = { image: 'jpg', video: 'mp4', audio: 'm4a', file: 'bin' };
const KIND_NAMES: Readonly<Record<string, string>> = { image: 'photo' };

export interface LineMessageService {
  openFresh: (options?: { scan?: boolean }) => ReturnType<LineSelfStore['openFresh']>;
  databasePath: () => string | null;
  downloadMessage: (req: MessageDownloadRequest) => Promise<DownloadResult>;
}

export interface LineMessageSourceDeps {
  enabled: () => boolean;
  account?: string;
  name?: string;
  openChats?: boolean;
  ownIds?: () => ReadonlySet<string> | null;
  service: () => Promise<LineMessageService>;
  scanTokens: () => Promise<string[]>;
  sentByYobi: (id: string) => boolean;
  botUserId?: () => string;
  heard: () => string[];
  deliver: (message: IncomingChatMessage) => void;
  onLog: (line: string) => void;
  now?: () => number;
  watcher?: (store: LineSelfStore, ownMid: string, query: (reader: LineReader, mark: MessageMark, limit: number) => WatchedMessage[], onMessages: (rows: WatchedMessage[]) => Promise<void>) => ChatWatcher;
}

type ChatWatcher = Pick<LineSelfWatcher, 'start' | 'stop'> & Partial<Pick<LineSelfWatcher, 'position'>>;

export function lineIncomingMessage(
  row: WatchedMessage,
  chatName: string,
  opts: {
    sentByYobi: (id: string) => boolean;
    fetch: (row: WatchedMessage, kind: string) => (() => Promise<string | null>) | undefined;
    botUserId?: string;
    account?: string;
  },
): IncomingChatMessage | null {
  const m = row.message;
  if (m.event || m.original_type || m.undecryptable) return null;
  const id = m.id ?? '';
  const content = m.content ?? '';
  if ((m.type === 'text' && isYobiReply(content)) || (id && opts.sentByYobi(id))) return null;
  if (m.sender_id && opts.botUserId && m.sender_id.toLowerCase() === opts.botUserId.toLowerCase()) return null;
  const isText = m.type === 'text';
  const kind = isText ? undefined : KIND_NAMES[m.type] ?? m.type;
  const fetchFile = MEDIA_EXT[m.type] ? opts.fetch(row, m.type) : undefined;
  return {
    platform: 'lineSelf',
    ...(opts.account ? { account: opts.account } : {}),
    ...(id ? { id } : {}),
    chatId: row.chatId,
    chatName,
    from: m.sender,
    text: isText ? content : m.type === 'file' ? m.filename ?? '' : '',
    ...(kind ? { kind } : {}),
    ...(fetchFile ? { fetchFile } : {}),
  };
}

export class LineMessageSource {
  private watcher: ChatWatcher | null = null;
  private ownMid = '';
  private chats = new Map<string, string>();
  private chatKey = '';
  private leftOff: MessageMark | undefined;
  private firstHeard = new Map<string, MessageMark>();
  private resolveTimer: ReturnType<typeof setTimeout> | null = null;
  private refreshing: Promise<void> = Promise.resolve();
  private tokens: { list: string[]; at: number } | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryDelay = 0;
  private readonly now: () => number;
  private readonly logTag: string;

  constructor(private readonly deps: LineMessageSourceDeps) {
    this.now = deps.now ?? Date.now;
    this.logTag = deps.name ? `[lineMessages ${deps.name}]` : '[lineMessages]';
  }

  private log(line: string): void {
    this.deps.onLog(`${this.logTag} ${line}`);
  }

  refresh(automatic = false): Promise<void> {
    this.refreshing = this.refreshing.then(async () => {
      try {
        await this.apply(!automatic);
        this.retryDelay = 0;
      } catch (err: unknown) {
        this.log(`could not start: ${err instanceof Error ? err.message : String(err)}`);
        if (automatic && isLineError(err) && err.code === 'NO_KEY_DECRYPTED') {
          this.log("no stored LINE key, and a retry never scans LINE's memory: message triggers wait until LINE is read once (switch the LINE connector off and on, or use a LINE tool)");
        }
        this.retryLater();
      }
    });
    return this.refreshing;
  }

  private retryLater(): void {
    this.clearRetry();
    if (this.deps.heard().length === 0 || !this.deps.enabled()) return;
    this.retryDelay = this.retryDelay > 0 ? Math.min(this.retryDelay * 2, RETRY_MAX_MS) : RETRY_FIRST_MS;
    this.log(`trying again in ${Math.round(this.retryDelay / 1000)} s`);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.refresh(true);
    }, this.retryDelay);
  }

  private clearRetry(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  stop(): void {
    this.watcher?.stop();
    this.watcher = null;
    this.forgetPlaces();
    this.chats = new Map();
    this.chatKey = '';
    if (this.resolveTimer) clearTimeout(this.resolveTimer);
    this.resolveTimer = null;
    this.clearRetry();
    this.retryDelay = 0;
  }

  private async apply(scan: boolean): Promise<void> {
    const wanted = this.deps.heard();
    if (wanted.length === 0 || !this.deps.enabled()) {
      if (this.watcher) this.log('no flow listens to LINE chats now — stopped reading');
      this.stop();
      return;
    }
    this.clearRetry();
    const service = await this.deps.service();
    const { reader, close } = await service.openFresh(scan ? {} : { scan: false });
    let ownMid: string;
    let latest: MessageMark;
    const chats = new Map<string, string>();
    let unresolved: string[];
    try {
      ownMid = reader.myMid();
      latest = latestMessageMark(reader.access());
      const targets = [
        ...reader.listChats({ limit: MAX_LIMIT })
          .filter((chat) => this.deps.openChats !== false || chat.type !== 'open')
          .map((chat) => ({ id: chat.chat_id, name: chat.name })),
        ...lineSelfTargets(reader),
      ];
      for (const target of targets) {
        if (!chats.has(target.id) && messageChatMatches(target, wanted)) chats.set(target.id, target.name);
      }
      unresolved = wanted.filter((entry) => !targets.some((target) => messageChatMatches(target, [entry])));
    } finally {
      close();
    }
    if (this.resolveTimer) clearTimeout(this.resolveTimer);
    this.resolveTimer = null;
    if (unresolved.length > 0) {
      this.log(`no LINE group or friend named ${unresolved.map((n) => `"${n}"`).join(', ')} — looking again in a minute`);
      this.resolveTimer = setTimeout(() => { void this.refresh(true); }, RESOLVE_AGAIN_MS);
    }
    const key = [...chats.keys()].sort().join(',');
    this.chats = chats;
    const samePerson = ownMid === this.ownMid;
    if (samePerson && key === this.chatKey && this.watcher) return;
    if (this.watcher) this.leftOff = this.watcher.position?.();
    this.watcher?.stop();
    this.watcher = null;
    if (!samePerson) this.forgetPlaces();
    this.firstHeard = new Map([...chats.keys()].map((id) => {
      const first = this.firstHeard.get(id);
      return [id, first && first.byRow === latest.byRow && first.rowId <= latest.rowId ? first : latest];
    }));
    this.ownMid = ownMid;
    this.chatKey = key;
    if (chats.size === 0) {
      this.forgetPlaces();
      return;
    }
    const ids = [...chats.keys()];
    const store: LineSelfStore = { openFresh: () => service.openFresh(), databasePath: async () => service.databasePath() };
    const query = (r: LineReader, mark: MessageMark, limit: number): WatchedMessage[] =>
      chatMessagesAfter(r.access(), mark, { chatIds: ids, limit });
    let over = false;
    const onMessages = async (rows: WatchedMessage[]): Promise<void> => this.handOn(rows, service, () => over);
    const made = this.deps.watcher
      ? this.deps.watcher(store, ownMid, query, onMessages)
      : new LineSelfWatcher({ store, ownMid, query, onMessages, onLog: this.deps.onLog, logTag: this.logTag });
    const watcher: ChatWatcher = {
      start: (from) => made.start(from),
      stop: () => { over = true; made.stop(); },
      position: () => made.position?.() ?? latest,
    };
    try {
      await watcher.start(this.leftOff);
    } catch (err: unknown) {
      watcher.stop();
      this.chatKey = '';
      throw err;
    }
    this.leftOff = undefined;
    this.watcher = watcher;
    this.log(`reading ${chats.size} LINE chat(s) for flows`);
  }

  private forgetPlaces(): void {
    this.leftOff = undefined;
    this.firstHeard = new Map();
  }

  private isHistory(row: WatchedMessage): boolean {
    const first = this.firstHeard.get(row.chatId);
    return first !== undefined && (first.byRow ? row.rowId <= first.rowId : row.createdMs <= first.createdMs);
  }

  private async handOn(rows: WatchedMessage[], service: LineMessageService, over: () => boolean): Promise<void> {
    const ownIds = this.deps.ownIds?.();
    if (ownIds === null || rows.some(({ message }) => message.from_me || ownIds?.has((message.sender_id ?? '').toLowerCase()))) await lineSendsSettled();
    if (over()) return;
    const botUserId = this.deps.botUserId?.() ?? '';
    for (const row of rows) {
      const name = this.chats.get(row.chatId);
      if (name === undefined || this.isHistory(row)) continue;
      const message = lineIncomingMessage(row, name, {
        sentByYobi: (id) => this.deps.sentByYobi(id) || sentThroughLine(id),
        fetch: (r, type) => this.fetcher(r, type, service),
        ...(botUserId ? { botUserId } : {}),
        ...(this.deps.account ? { account: this.deps.account } : {}),
      });
      if (message) this.deps.deliver(message);
    }
  }

  private fetcher(row: WatchedMessage, type: string, service: LineMessageService): (() => Promise<string | null>) | undefined {
    const id = row.message.id;
    const sentName = row.message.filename;
    if (!id || (sentName && isRunnableName(sentName))) return undefined;
    return async () => {
      const result = await service.downloadMessage({
        chatId: row.chatId,
        id,
        dir: botMediaTempDir(),
        fileName: safeLocalFileName(sentName, MEDIA_EXT[type] ?? 'bin'),
        maxBytes: BOT_MEDIA_MAX_BYTES,
        tokens: () => this.keptTokens(),
      });
      if (result.status !== 'downloaded' || !result.saved_as) {
        this.log(`a ${type} was not fetched: ${result.status}${result.note ? ` (${result.note})` : ''}`);
        return null;
      }
      return result.saved_as;
    };
  }

  private async keptTokens(): Promise<string[]> {
    if (this.tokens && this.now() - this.tokens.at < TOKENS_KEPT_MS) return this.tokens.list;
    const list = await this.deps.scanTokens();
    this.tokens = { list, at: this.now() };
    return list;
  }
}
