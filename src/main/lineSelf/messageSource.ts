/**
 * LINE on this computer as a source for flows' message triggers: the chats some flow hears, read
 * from LINE PC's database each time LINE writes (the same watcher as the LINE PC bot, its own
 * instance and query), whether or not the bot is on — only the LINE connector must be.
 *
 * - The triggers name chats by id (the editor) or by name (the AI build, a hand-written flow); a
 *   name is looked up among every chat LINE PC lists (the editor's picker offers the same) and the
 *   groups and friends a flow may send to (`lineSelfTargets`: a group never opened on this PC). A
 *   name that matches nothing is looked up again a minute later (a group made since).
 * - Every change of the heard chats starts reading afresh from the newest row: messages stored
 *   while no flow heard a chat are history, never a flood of runs.
 * - Yobi's own messages never trigger: the "[Yobi] " lines, whatever went out through LineService
 *   (the LINE PC bot, `line_send`; their ids are kept, and the user's own rows wait for the sends in
 *   flight) and what the Messaging API bot itself posts (its own user id, from the bot's account
 *   info; other official accounts still trigger) — so a flow sending to a chat it hears does not
 *   run itself again.
 * - A start that fails (LINE not running, the database locked) is tried again after a minute, up to
 *   five minutes apart, with the stored key only: an automatic retry never scans LINE's memory. With
 *   no stored key every retry fails until something else reads LINE once (the LINE PC bot, a LINE
 *   tool, the connector switched on); the log says so.
 * - Pictures and files are fetched by the hub only for a flow that reads them, ≤ 20 MB, never a
 *   program, into the bots' temp folder under a name Yobi makes.
 */
import { BOT_MEDIA_MAX_BYTES } from '../botChat/attachmentPlan';
import { botMediaTempDir, safeLocalFileName } from '../botChat/mediaTemp';
import { isRunnableName } from '../executableFiles';
import { chatMessagesAfter, type WatchedMessage } from '../line/ownMessages';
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
/** A failed start is tried again after a minute, then twice as long each time, at most this. */
export const RETRY_FIRST_MS = 60_000;
export const RETRY_MAX_MS = 5 * 60_000;
const TOKENS_KEPT_MS = 10 * 60_000;

/** The kinds that carry a picture or file, and the extension a copy gets when the sender's is not kept. */
const MEDIA_EXT: Readonly<Record<string, string>> = { image: 'jpg', video: 'mp4', audio: 'm4a', file: 'bin' };
const KIND_NAMES: Readonly<Record<string, string>> = { image: 'photo' };

export interface LineMessageService {
  /** `scan: false` opens only with the stored key, never reading LINE's memory. */
  openFresh: (options?: { scan?: boolean }) => ReturnType<LineSelfStore['openFresh']>;
  databasePath: () => string | null;
  downloadMessage: (req: MessageDownloadRequest) => Promise<DownloadResult>;
}

export interface LineMessageSourceDeps {
  /** The LINE connector is on, on Windows. */
  enabled: () => boolean;
  service: () => Promise<LineMessageService>;
  scanTokens: () => Promise<string[]>;
  /** A message the LINE PC bot sent (by LINE's id). Whatever went through LineService is dropped too. */
  sentByYobi: (id: string) => boolean;
  /** The Messaging API bot's own user id while it runs ('' = off or not known yet): what it posts is Yobi's own. */
  botUserId?: () => string;
  heard: () => string[];
  deliver: (message: IncomingChatMessage) => void;
  onLog: (line: string) => void;
  now?: () => number;
  /** Makes the watcher; absent = the default one. */
  watcher?: (store: LineSelfStore, ownMid: string, query: (reader: LineReader, mark: Parameters<typeof chatMessagesAfter>[1], limit: number) => WatchedMessage[], onMessages: (rows: WatchedMessage[]) => Promise<void>) => { start: () => Promise<void>; stop: () => void };
}

/** One stored row as a message for the triggers; null for what is not something someone said. */
export function lineIncomingMessage(
  row: WatchedMessage,
  chatName: string,
  opts: {
    sentByYobi: (id: string) => boolean;
    fetch: (row: WatchedMessage, kind: string) => (() => Promise<string | null>) | undefined;
    /** The Messaging API bot's user id: its rows are Yobi's own posts. */
    botUserId?: string;
  },
): IncomingChatMessage | null {
  const m = row.message;
  if (m.event || m.original_type || m.undecryptable) return null;
  const id = m.id ?? '';
  const content = m.content ?? '';
  if ((m.type === 'text' && isYobiReply(content)) || (id && opts.sentByYobi(id))) return null;
  // LINE PC keeps mids in lower case; the Messaging API spells the same id with a capital U.
  if (m.sender_id && opts.botUserId && m.sender_id.toLowerCase() === opts.botUserId.toLowerCase()) return null;
  const isText = m.type === 'text';
  const kind = isText ? undefined : KIND_NAMES[m.type] ?? m.type;
  const fetchFile = MEDIA_EXT[m.type] ? opts.fetch(row, m.type) : undefined;
  return {
    platform: 'lineSelf',
    chatId: row.chatId,
    chatName,
    from: m.sender,
    text: isText ? content : m.type === 'file' ? m.filename ?? '' : '',
    ...(kind ? { kind } : {}),
    ...(fetchFile ? { fetchFile } : {}),
  };
}

export class LineMessageSource {
  private watcher: { start: () => Promise<void>; stop: () => void } | null = null;
  /** Heard chat id → its name, as last looked up. */
  private chats = new Map<string, string>();
  private chatKey = '';
  private resolveTimer: ReturnType<typeof setTimeout> | null = null;
  private refreshing: Promise<void> = Promise.resolve();
  private tokens: { list: string[]; at: number } | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryDelay = 0;
  private readonly now: () => number;

  constructor(private readonly deps: LineMessageSourceDeps) {
    this.now = deps.now ?? Date.now;
  }

  /**
   * Starts, restarts or stops reading to match the heard chats; calls run one after another.
   * `automatic` (a timer's retry) opens LINE's database with the stored key only, never scanning.
   */
  refresh(automatic = false): Promise<void> {
    this.refreshing = this.refreshing.then(async () => {
      try {
        await this.apply(!automatic);
        this.retryDelay = 0;
      } catch (err: unknown) {
        this.deps.onLog(`[lineMessages] could not start: ${err instanceof Error ? err.message : String(err)}`);
        if (automatic && isLineError(err) && err.code === 'NO_KEY_DECRYPTED') {
          this.deps.onLog("[lineMessages] no stored LINE key, and a retry never scans LINE's memory: message triggers wait until LINE is read once (switch the LINE connector off and on, or use a LINE tool)");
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
    this.deps.onLog(`[lineMessages] trying again in ${Math.round(this.retryDelay / 1000)} s`);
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
      if (this.watcher) this.deps.onLog('[lineMessages] no flow listens to LINE chats now — stopped reading');
      this.stop();
      return;
    }
    this.clearRetry();
    const service = await this.deps.service();
    const { reader, close } = await service.openFresh(scan ? {} : { scan: false });
    let ownMid: string;
    const chats = new Map<string, string>();
    let unresolved: string[];
    try {
      ownMid = reader.myMid();
      const targets = [
        ...reader.listChats({ limit: MAX_LIMIT }).map((chat) => ({ id: chat.chat_id, name: chat.name })),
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
      this.deps.onLog(`[lineMessages] no LINE group or friend named ${unresolved.map((n) => `"${n}"`).join(', ')} — looking again in a minute`);
      this.resolveTimer = setTimeout(() => { void this.refresh(true); }, RESOLVE_AGAIN_MS);
    }
    const key = [...chats.keys()].sort().join(',');
    this.chats = chats;
    if (key === this.chatKey && this.watcher) return;
    this.watcher?.stop();
    this.watcher = null;
    this.chatKey = key;
    if (chats.size === 0) return;
    const ids = [...chats.keys()];
    const store: LineSelfStore = { openFresh: () => service.openFresh(), databasePath: async () => service.databasePath() };
    const query = (r: LineReader, mark: Parameters<typeof chatMessagesAfter>[1], limit: number): WatchedMessage[] =>
      chatMessagesAfter(r.access(), mark, { chatIds: ids, limit });
    const onMessages = async (rows: WatchedMessage[]): Promise<void> => this.handOn(rows, service);
    const watcher = this.deps.watcher
      ? this.deps.watcher(store, ownMid, query, onMessages)
      : new LineSelfWatcher({ store, ownMid, query, onMessages, onLog: this.deps.onLog, logTag: '[lineMessages]' });
    try {
      await watcher.start();
    } catch (err: unknown) {
      watcher.stop();
      this.chatKey = '';
      throw err;
    }
    this.watcher = watcher;
    this.deps.onLog(`[lineMessages] reading ${chats.size} LINE chat(s) for flows`);
  }

  private async handOn(rows: WatchedMessage[], service: LineMessageService): Promise<void> {
    // A send's row can land before the send returns the id it is known by.
    if (rows.some((row) => row.message.from_me)) await lineSendsSettled();
    const botUserId = this.deps.botUserId?.() ?? '';
    for (const row of rows) {
      const name = this.chats.get(row.chatId);
      if (name === undefined) continue;
      const message = lineIncomingMessage(row, name, {
        sentByYobi: (id) => this.deps.sentByYobi(id) || sentThroughLine(id),
        fetch: (r, type) => this.fetcher(r, type, service),
        ...(botUserId ? { botUserId } : {}),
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
        this.deps.onLog(`[lineMessages] a ${type} was not fetched: ${result.status}${result.note ? ` (${result.note})` : ''}`);
        return null;
      }
      return result.saved_as;
    };
  }

  /** The tokens a fetch tries, scanned once and kept a while (a scan reads LINE's memory). */
  private async keptTokens(): Promise<string[]> {
    if (this.tokens && this.now() - this.tokens.at < TOKENS_KEPT_MS) return this.tokens.list;
    const list = await this.deps.scanTokens();
    this.tokens = { list, at: this.now() };
    return list;
  }
}
