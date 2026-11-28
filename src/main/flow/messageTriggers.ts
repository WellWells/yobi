/**
 * Message triggers: a flow runs when someone writes in a chat it hears. The sources (LINE on this
 * computer, the Telegram groups the bot is in) hand every new message of a heard chat to
 * `deliverChatMessage`; this module decides which flows want it and when they run.
 *
 * - Lines that come together are one run: an album, a caption typed after its photo, a thought
 *   over several lines. A chat's messages wait until it has been quiet for `BURST_QUIET_MS`, never
 *   longer than `BURST_MAX_MS` from the first, and at most `MAX_BURST_MESSAGES` go in one run.
 * - A flow runs one burst at a time, in the order they came; at most `MAX_PENDING_BURSTS` wait
 *   behind it (a busy group must not queue an afternoon of runs), the rest are dropped and logged.
 * - Keywords: a burst runs when any of its messages holds one.
 * - Pictures and files are fetched only for a flow that reads `{{message.files}}`, just before its
 *   run, as scratch copies in the bots' temp folder; they are the run's own files (a bot step may
 *   attach them) and are deleted when the run ends.
 */
import { deleteTempAttachments } from '../botChat/mediaTemp';
import { sendLog } from '../helpers';
import { PRODUCED_FILES_KEY } from './interpolation';
import {
  MESSAGE_FILES_VAR,
  MESSAGE_PLATFORM_NAMES,
  MESSAGE_TRIGGER_VAR,
  isMessageSourcePlatform,
  matchesMessageKeywords,
  messageChatMatches,
  messageKeywords,
  messageTriggerChats,
} from '../../shared/flowMessageTrigger';
import type { MessageSourcePlatform, TriggerConfig } from '../../shared/types';

export const BURST_QUIET_MS = 3_000;
export const BURST_MAX_MS = 15_000;
export const MAX_BURST_MESSAGES = 30;
export const MAX_PENDING_BURSTS = 5;
/** At most this many pictures and files are fetched for one run (a full album). */
export const MAX_BURST_FILES = 10;

/** What a source hands on: one message of a chat it reads. */
export interface IncomingChatMessage {
  platform: MessageSourcePlatform;
  chatId: string;
  chatName: string;
  /** Who wrote it, as the app shows them. */
  from: string;
  /** Its words (a caption for a picture); '' when there are none. */
  text: string;
  /** What it is when it is not only words: 'photo', 'video', 'file', 'sticker'… */
  kind?: string;
  /** Fetches its picture or file as a scratch copy; null when it cannot be had. */
  fetchFile?: () => Promise<string | null>;
}

interface Watch {
  flowId: string;
  flowName: string;
  platform: MessageSourcePlatform;
  chats: string[];
  keywords: string[];
  wantsFiles: boolean;
}

interface Burst {
  watch: Watch;
  chatName: string;
  messages: IncomingChatMessage[];
  startedAt: number;
  timer: ReturnType<typeof setTimeout> | null;
}

/** Starts the flow with this context and resolves when its run has ended. */
export type MessageRunHandler = (flowId: string, context: Record<string, string>) => Promise<unknown>;

export interface MessageTriggerDeps {
  now?: () => number;
  log?: (line: string) => void;
  deleteFiles?: (paths: readonly string[]) => Promise<void>;
}

/** The run's variables for one burst; `files` are the fetched copies. */
export function messageRunContext(platform: MessageSourcePlatform, chatName: string, messages: readonly IncomingChatMessage[], files: readonly string[]): Record<string, string> {
  const lines = messages.map((m) => {
    const what = m.kind ? `[${m.kind}]` : '';
    const body = [what, m.text.trim()].filter(Boolean).join(' ');
    return m.from ? `${m.from}: ${body}` : body;
  });
  const senders = [...new Set(messages.map((m) => m.from).filter(Boolean))];
  return {
    [MESSAGE_TRIGGER_VAR]: lines.join('\n'),
    [`${MESSAGE_TRIGGER_VAR}.text`]: messages.map((m) => m.text.trim()).filter(Boolean).join('\n'),
    [`${MESSAGE_TRIGGER_VAR}.from`]: senders.join(', '),
    [`${MESSAGE_TRIGGER_VAR}.chat`]: chatName,
    [`${MESSAGE_TRIGGER_VAR}.platform`]: MESSAGE_PLATFORM_NAMES[platform],
    [MESSAGE_FILES_VAR]: files.join('\n'),
    [`${MESSAGE_TRIGGER_VAR}.count`]: String(messages.length),
    ...(files.length > 0 ? { [PRODUCED_FILES_KEY]: JSON.stringify(files) } : {}),
  };
}

export class MessageTriggers {
  private readonly watches = new Map<string, Watch[]>();
  private readonly bursts = new Map<string, Burst>();
  /** Per flow: the bursts waiting for its run, and whether one is running. */
  private readonly queues = new Map<string, { pending: Burst[]; running: boolean }>();
  private readonly listeners = new Set<() => void>();
  private readonly now: () => number;
  private readonly log: (line: string) => void;
  private readonly deleteFiles: (paths: readonly string[]) => Promise<void>;

  constructor(private readonly run: MessageRunHandler, deps: MessageTriggerDeps = {}) {
    this.now = deps.now ?? Date.now;
    this.log = deps.log ?? sendLog;
    this.deleteFiles = deps.deleteFiles ?? ((paths) => deleteTempAttachments(paths));
  }

  /** A flow's message trigger; a trigger with no app or no chat hears nothing. */
  add(flowId: string, flowName: string, trigger: TriggerConfig, wantsFiles: boolean): void {
    const chats = messageTriggerChats(trigger);
    if (!isMessageSourcePlatform(trigger.messagePlatform) || chats.length === 0) {
      this.log(`💬 [Flow] "${flowName}" listens to no chat — its message trigger is not set up`);
      return;
    }
    const watch: Watch = {
      flowId,
      flowName,
      platform: trigger.messagePlatform,
      chats,
      keywords: messageKeywords(trigger.messageKeyword),
      wantsFiles,
    };
    this.watches.set(flowId, [...(this.watches.get(flowId) ?? []), watch]);
    this.adoptDetached(watch);
    this.changed();
  }

  /**
   * Stops hearing for the flow; its waiting bursts are dropped (and logged), a run in progress
   * finishes. A save removes and adds again in the same tick: bursts the new trigger still hears
   * carry over to it instead, since a message only gets one chance to run.
   */
  remove(flowId: string): void {
    if (!this.watches.delete(flowId)) return;
    queueMicrotask(() => this.dropDetached(flowId));
    this.changed();
  }

  /** The flow hears some chat right now. */
  hears(flowId: string): boolean {
    return this.watches.has(flowId);
  }

  /** Every chat (id or name, as the triggers name them) some flow hears on this app. */
  heardChats(platform: MessageSourcePlatform): string[] {
    const out = new Set<string>();
    for (const list of this.watches.values()) {
      for (const watch of list) if (watch.platform === platform) watch.chats.forEach((chat) => out.add(chat));
    }
    return [...out];
  }

  /** Called whenever the heard chats may have changed (a flow saved, switched, deleted). */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  deliver(message: IncomingChatMessage): void {
    const chat = { id: message.chatId, name: message.chatName };
    for (const list of this.watches.values()) {
      for (const watch of list) {
        if (watch.platform !== message.platform || !messageChatMatches(chat, watch.chats)) continue;
        this.addToBurst(watch, message);
      }
    }
  }

  /** Every waiting burst dropped (the app is closing). */
  clear(): void {
    for (const burst of this.bursts.values()) if (burst.timer) clearTimeout(burst.timer);
    this.bursts.clear();
    this.queues.clear();
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }

  private isDetached(burst: Burst): boolean {
    return !this.watches.get(burst.watch.flowId)?.includes(burst.watch);
  }

  /** Bursts a removed trigger of the same flow left behind move to `watch` when it hears their chat. */
  private adoptDetached(watch: Watch): void {
    const adopt = (burst: Burst): void => {
      if (burst.watch.flowId !== watch.flowId || burst.watch.platform !== watch.platform || !this.isDetached(burst)) return;
      const first = burst.messages[0];
      if (!first || !messageChatMatches({ id: first.chatId, name: first.chatName }, watch.chats)) return;
      burst.watch = watch;
    };
    for (const burst of this.bursts.values()) adopt(burst);
    this.queues.get(watch.flowId)?.pending.forEach(adopt);
  }

  /** After a removal: whatever no trigger of the flow took over is dropped and logged. */
  private dropDetached(flowId: string): void {
    let dropped = 0;
    let flowName = '';
    for (const [key, burst] of this.bursts) {
      if (burst.watch.flowId !== flowId || !this.isDetached(burst)) continue;
      if (burst.timer) clearTimeout(burst.timer);
      this.bursts.delete(key);
      dropped += burst.messages.length;
      flowName = burst.watch.flowName;
    }
    const queue = this.queues.get(flowId);
    if (queue) {
      queue.pending = queue.pending.filter((burst) => {
        if (!this.isDetached(burst)) return true;
        dropped += burst.messages.length;
        flowName = burst.watch.flowName;
        return false;
      });
      if (!queue.running && queue.pending.length === 0) this.queues.delete(flowId);
    }
    if (dropped > 0) this.log(`💬 [Flow] "${flowName}" stopped listening — ${dropped} waiting message(s) not run`);
  }

  private addToBurst(watch: Watch, message: IncomingChatMessage): void {
    const key = `${watch.flowId}\u0000${watch.platform}\u0000${message.chatId}`;
    let burst = this.bursts.get(key);
    if (!burst) {
      burst = { watch, chatName: message.chatName, messages: [], startedAt: this.now(), timer: null };
      this.bursts.set(key, burst);
    }
    burst.messages.push(message);
    if (burst.timer) clearTimeout(burst.timer);
    const full = burst.messages.length >= MAX_BURST_MESSAGES;
    const wait = full ? 0 : Math.min(BURST_QUIET_MS, Math.max(0, burst.startedAt + BURST_MAX_MS - this.now()));
    const done = burst;
    burst.timer = setTimeout(() => {
      if (this.bursts.get(key) === done) this.bursts.delete(key);
      this.enqueue(done);
    }, wait);
  }

  private enqueue(burst: Burst): void {
    const { watch } = burst;
    if (!burst.messages.some((m) => matchesMessageKeywords(m.text, watch.keywords))) return;
    if (!this.watches.get(watch.flowId)?.includes(watch)) return;
    const queue = this.queues.get(watch.flowId) ?? { pending: [], running: false };
    this.queues.set(watch.flowId, queue);
    if (queue.pending.length >= MAX_PENDING_BURSTS) {
      this.log(`💬 [Flow] "${watch.flowName}" already has ${MAX_PENDING_BURSTS} message runs waiting — ${burst.messages.length} message(s) from "${burst.chatName}" dropped`);
      return;
    }
    queue.pending.push(burst);
    if (!queue.running) void this.drain(watch.flowId, queue);
  }

  private async drain(flowId: string, queue: { pending: Burst[]; running: boolean }): Promise<void> {
    queue.running = true;
    try {
      for (let burst = queue.pending.shift(); burst; burst = queue.pending.shift()) {
        if (!this.watches.get(flowId)?.includes(burst.watch)) continue;
        await this.runBurst(burst);
      }
    } finally {
      queue.running = false;
      if (this.queues.get(flowId) === queue && queue.pending.length === 0) this.queues.delete(flowId);
    }
  }

  private async runBurst(burst: Burst): Promise<void> {
    const { watch, messages } = burst;
    const files = watch.wantsFiles ? await this.fetchFiles(watch, messages) : [];
    this.log(`💬 [Flow] "${watch.flowName}" started by ${messages.length} message(s) in "${burst.chatName}"`);
    try {
      await this.run(watch.flowId, messageRunContext(watch.platform, burst.chatName, messages, files));
    } catch (err: unknown) {
      this.log(`❌ [Flow] "${watch.flowName}" message run failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      if (files.length > 0) await this.deleteFiles(files).catch(() => undefined);
    }
  }

  private async fetchFiles(watch: Watch, messages: readonly IncomingChatMessage[]): Promise<string[]> {
    const files: string[] = [];
    for (const message of messages) {
      if (!message.fetchFile) continue;
      if (files.length >= MAX_BURST_FILES) {
        this.log(`💬 [Flow] "${watch.flowName}": more than ${MAX_BURST_FILES} pictures or files in one go — the rest are left out`);
        break;
      }
      try {
        const file = await message.fetchFile();
        if (file) files.push(file);
      } catch (err: unknown) {
        this.log(`💬 [Flow] "${watch.flowName}": a ${message.kind ?? 'file'} from "${message.chatName}" could not be fetched: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return files;
  }
}

/*
 * The registry the sources deliver to: the flow manager's, set when it is made. Sources live in
 * the bot and LINE modules, which must not import the flow manager.
 */
let active: MessageTriggers | null = null;
const sourceListeners = new Set<() => void>();
let unsubscribe: (() => void) | null = null;

export function setActiveMessageTriggers(triggers: MessageTriggers | null): void {
  unsubscribe?.();
  active = triggers;
  unsubscribe = triggers?.onChange(() => { for (const listener of sourceListeners) listener(); }) ?? null;
  for (const listener of sourceListeners) listener();
}

/** A source hands on one message of a chat it reads; nothing happens when no flow hears it. */
export function deliverChatMessage(message: IncomingChatMessage): void {
  active?.deliver(message);
}

/** The chats some flow hears on this app (by id or name), for a source deciding what to read. */
export function heardChats(platform: MessageSourcePlatform): string[] {
  return active?.heardChats(platform) ?? [];
}

/** A source learns when the heard chats change, to start or stop reading. */
export function onHeardChatsChanged(listener: () => void): () => void {
  sourceListeners.add(listener);
  return () => sourceListeners.delete(listener);
}
