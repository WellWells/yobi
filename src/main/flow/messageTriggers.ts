import { deleteTempAttachments } from '../botChat/mediaTemp';
import { sendLog, sendToRenderer } from '../helpers';
import { getLangCache, t } from '../i18n';
import { PRODUCED_FILES_KEY } from './interpolation';
import {
  MESSAGE_FILES_VAR,
  MESSAGE_PLATFORM_NAMES,
  MESSAGE_TRIGGER_VAR,
  isMessageSourcePlatform,
  matchesMessageKeywords,
  messageChatMatches,
  messageKeywords,
  messageTriggerAccount,
  messageTriggerChats,
} from '../../shared/flowMessageTrigger';
import { IPC } from '../../shared/types';
import type { MessageSourcePlatform, TriggerConfig } from '../../shared/types';

export const BURST_QUIET_MS = 3_000;
export const BURST_MAX_MS = 15_000;
export const MAX_BURST_MESSAGES = 30;
export const MAX_PENDING_BURSTS = 5;
export const MAX_MERGED_MESSAGES = 200;
export const MAX_BURST_FILES = 10;
const STARTED_IDS_KEPT = 5_000;
const FILE_KINDS: ReadonlySet<string> = new Set(['photo', 'video', 'voice', 'audio', 'file']);

export interface IncomingChatMessage {
  platform: MessageSourcePlatform;
  account?: string;
  accountId?: string;
  accountMoved?: () => boolean;
  id?: string;
  chatId: string;
  chatName: string;
  from: string;
  text: string;
  kind?: string;
  fetchFile?: () => Promise<string | null>;
}

interface Watch {
  flowId: string;
  flowName: string;
  platform: MessageSourcePlatform;
  account: string;
  chats: string[];
  keywords: string[];
  wantsFiles: boolean;
  recipients: string;
}

interface Burst {
  watch: Watch;
  chatName: string;
  messages: IncomingChatMessage[];
  copies: IncomingChatMessage[];
  whole?: readonly IncomingChatMessage[];
  startedAt: number;
  timer: ReturnType<typeof setTimeout> | null;
  dropped?: boolean;
}

export type MessageRunHandler = (flowId: string, context: Record<string, string>, stillHeard: () => boolean) => Promise<unknown>;

interface BurstQueue {
  pending: Burst[];
  current: Burst | null;
}

export interface MessageTriggerDeps {
  now?: () => number;
  log?: (line: string) => void;
  deleteFiles?: (paths: readonly string[]) => Promise<void>;
}

function hearsMessage(watch: Watch, message: IncomingChatMessage): boolean {
  return watch.platform === message.platform && watch.account === (message.account ?? '')
    && messageChatMatches({ id: message.chatId, name: message.chatName }, watch.chats);
}

export function messageRunContext(platform: MessageSourcePlatform, chatName: string, messages: readonly IncomingChatMessage[], files: readonly string[], missing: ReadonlySet<IncomingChatMessage> = new Set()): Record<string, string> {
  const lines = messages.map((m) => {
    const what = m.kind ? `[${m.kind}]` : '';
    const body = [what, m.text.trim(), missing.has(m) ? t(getLangCache(), 'flow.message.fileMissing') : ''].filter(Boolean).join(' ');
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
  private readonly queues = new Map<string, BurstQueue>();
  private readonly started = new Map<string, Set<string>>();
  private readonly listeners = new Set<() => void>();
  private readonly now: () => number;
  private readonly log: (line: string) => void;
  private readonly deleteFiles: (paths: readonly string[]) => Promise<void>;

  constructor(private readonly run: MessageRunHandler, deps: MessageTriggerDeps = {}) {
    this.now = deps.now ?? Date.now;
    this.log = deps.log ?? sendLog;
    this.deleteFiles = deps.deleteFiles ?? ((paths) => deleteTempAttachments(paths));
  }

  add(flowId: string, flowName: string, trigger: TriggerConfig, wantsFiles: boolean, recipients = ''): void {
    const chats = messageTriggerChats(trigger);
    if (!isMessageSourcePlatform(trigger.messagePlatform) || chats.length === 0) {
      this.log(`💬 [Flow] "${flowName}" listens to no chat — its message trigger is not set up`);
      return;
    }
    const watch: Watch = {
      flowId,
      flowName,
      platform: trigger.messagePlatform,
      account: messageTriggerAccount(trigger),
      chats,
      keywords: messageKeywords(trigger.messageKeyword),
      wantsFiles,
      recipients,
    };
    this.watches.set(flowId, [...(this.watches.get(flowId) ?? []), watch]);
    this.adoptDetached(watch);
    this.changed();
  }

  remove(flowId: string): void {
    if (!this.watches.delete(flowId)) return;
    queueMicrotask(() => this.dropDetached(flowId));
    this.changed();
  }

  heardChats(platform: MessageSourcePlatform, account = ''): string[] {
    const out = new Set<string>();
    for (const watch of [...this.watches.values()].flat()) {
      if (watch.platform === platform && watch.account === account) watch.chats.forEach((chat) => out.add(chat));
    }
    return [...out];
  }

  heardAccounts(): string[] {
    return [...new Set([...this.watches.values()].flat().filter((watch) => watch.platform === 'lineSelf').map((watch) => watch.account))];
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  deliver(message: IncomingChatMessage): void {
    for (const flowId of this.watches.keys()) this.deliverTo(flowId, message);
  }

  private deliverTo(flowId: string, message: IncomingChatMessage): void {
    const watch = this.watches.get(flowId)?.find((one) => hearsMessage(one, message));
    if (watch) this.addToBurst(watch, message);
  }

  clear(): void {
    for (const burst of this.bursts.values()) if (burst.timer) clearTimeout(burst.timer);
    this.bursts.clear();
    this.queues.clear();
    this.started.clear();
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }

  private isDetached(burst: Burst): boolean {
    return burst.dropped === true || !this.watches.get(burst.watch.flowId)?.includes(burst.watch) || burst.messages[0]?.accountMoved?.() === true;
  }

  private giveUp(burst: Burst): void {
    const { flowId, recipients } = burst.watch;
    if (this.watches.get(flowId)?.some((watch) => watch.recipients !== recipients)) return;
    for (const { id } of burst.messages) if (id) this.started.get(flowId)?.delete(id);
    for (const copy of burst.copies.splice(0)) this.deliverTo(flowId, copy);
  }

  private logNotRun({ watch, chatName, messages }: Burst): void {
    this.log(`💬 [Flow] "${watch.flowName}" stopped listening to "${chatName}" — ${messages.length} message(s) not run`);
  }

  private adoptDetached(watch: Watch): void {
    const adopt = (burst: Burst, queued = true): void => {
      if (burst.dropped || burst.watch.recipients !== watch.recipients) return;
      const { flowId, platform, account } = burst.watch;
      if (flowId !== watch.flowId || platform !== watch.platform || account !== watch.account || !this.isDetached(burst)) return;
      const first = burst.messages[0];
      if (!first || !messageChatMatches({ id: first.chatId, name: first.chatName }, watch.chats)) return;
      if (queued && ![...burst.whole ?? [], ...burst.messages].some(({ text }) => matchesMessageKeywords(text, watch.keywords))) return;
      burst.watch = watch;
    };
    for (const burst of this.bursts.values()) adopt(burst, false);
    const queue = this.queues.get(watch.flowId);
    if (queue?.current) adopt(queue.current);
    queue?.pending.forEach((burst) => adopt(burst));
  }

  private dropDetached(flowId: string): void {
    if (!this.watches.has(flowId)) this.started.delete(flowId);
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
    if (queue?.current && this.isDetached(queue.current)) queue.current.dropped = true;
    const left = queue?.pending.filter((burst) => this.isDetached(burst)) ?? [];
    if (queue) {
      queue.pending = queue.pending.filter((burst) => !left.includes(burst));
      if (!queue.current && queue.pending.length === 0) this.queues.delete(flowId);
    }
    for (const burst of left) {
      dropped += burst.messages.length;
      flowName = burst.watch.flowName;
      this.giveUp(burst);
    }
    if (dropped > 0) this.log(`💬 [Flow] "${flowName}" stopped listening — ${dropped} waiting message(s) not run`);
  }

  private addToBurst(watch: Watch, message: IncomingChatMessage): void {
    const key = [watch.flowId, watch.platform, watch.account, message.accountId, message.chatId].join('\u0000');
    let burst = this.bursts.get(key);
    if (!burst) {
      burst = { watch, chatName: message.chatName, messages: [], copies: [], startedAt: this.now(), timer: null };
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

  private notStarted(burst: Burst): IncomingChatMessage[] {
    const { flowId } = burst.watch;
    const started = this.started.get(flowId);
    const own = new Set<string>();
    return burst.messages.filter((message) => {
      const { id } = message;
      if (!id) return true;
      if (started?.has(id)) this.keepCopy(flowId, message);
      if (started?.has(id) || own.has(id)) return false;
      own.add(id);
      return true;
    });
  }

  private keepCopy(flowId: string, copy: IncomingChatMessage): void {
    const queue = this.queues.get(flowId);
    [queue?.current, ...(queue?.pending ?? [])].find((burst) => burst?.messages.some(({ id }) => id === copy.id))?.copies.push(copy);
  }

  private markStarted(flowId: string, messages: readonly IncomingChatMessage[]): void {
    const ids = this.started.get(flowId) ?? new Set<string>();
    for (const { id } of messages) if (id) ids.add(id);
    for (const id of ids) {
      if (ids.size <= STARTED_IDS_KEPT) break;
      ids.delete(id);
    }
    if (ids.size > 0) this.started.set(flowId, ids);
  }

  private enqueue(burst: Burst): void {
    const { watch } = burst;
    burst.messages = this.notStarted(burst);
    const wanted = burst.messages.some((message) => this.watches.get(watch.flowId)
      ?.some((one) => hearsMessage(one, message) && matchesMessageKeywords(message.text, one.keywords)));
    if (!wanted) return;
    if (this.isDetached(burst)) return this.logNotRun(burst);
    const queue: BurstQueue = this.queues.get(watch.flowId) ?? { pending: [], current: null };
    this.queues.set(watch.flowId, queue);
    this.markStarted(watch.flowId, burst.messages);
    const joined = queue.pending.length >= MAX_PENDING_BURSTS ? [...queue.pending].reverse().find((one) => sameChat(one, burst)) : undefined;
    if (joined && canJoin(joined, burst)) {
      joined.messages.push(...burst.messages);
      joined.copies.push(...burst.copies);
      this.log(`💬 [Flow] "${watch.flowName}" already has ${queue.pending.length} message runs waiting — ${burst.messages.length} message(s) from "${burst.chatName}" go with the last one of that chat`);
    } else queue.pending.push(burst);
    if (!queue.current) void this.drain(watch.flowId, queue);
  }

  private async drain(flowId: string, queue: BurstQueue): Promise<void> {
    try {
      for (let burst = queue.pending.shift(); burst; burst = queue.pending.shift()) {
        const rest = splitByFiles(burst);
        if (rest) queue.pending.unshift(rest);
        queue.current = burst;
        if (!await this.runBurst(burst)) this.giveUp(burst);
      }
    } finally {
      queue.current = null;
      if (this.queues.get(flowId) === queue && queue.pending.length === 0) this.queues.delete(flowId);
    }
  }

  private async runBurst(burst: Burst): Promise<boolean> {
    const { watch, messages } = burst;
    const { files, missing } = watch.wantsFiles && !this.isDetached(burst) ? await this.fetchFiles(watch, messages) : { files: [], missing: undefined };
    try {
      if (this.isDetached(burst)) {
        this.logNotRun(burst);
        return false;
      }
      this.log(`💬 [Flow] "${watch.flowName}" started by ${messages.length} message(s) in "${burst.chatName}"`);
      const ran = await this.run(watch.flowId, messageRunContext(watch.platform, burst.chatName, messages, files, missing), () => !this.isDetached(burst));
      return ran !== undefined;
    } catch (err: unknown) {
      this.log(`❌ [Flow] "${watch.flowName}" message run failed: ${err instanceof Error ? err.message : String(err)}`);
      return true;
    } finally {
      if (files.length > 0) await this.deleteFiles(files).catch(() => undefined);
    }
  }

  private async fetchFiles(watch: Watch, messages: readonly IncomingChatMessage[]): Promise<{ files: string[]; missing: Set<IncomingChatMessage> }> {
    const files: string[] = [];
    const missing = new Set<IncomingChatMessage>();
    for (const message of messages) {
      if (!message.fetchFile && !FILE_KINDS.has(message.kind ?? '')) continue;
      const file = await message.fetchFile?.().catch((err: unknown) => {
        this.log(`💬 [Flow] "${watch.flowName}": a ${message.kind ?? 'file'} from "${message.chatName}" could not be fetched: ${err instanceof Error ? err.message : String(err)}`);
        return null;
      });
      if (file) files.push(file);
      else missing.add(message);
    }
    return { files, missing };
  }
}

function sameChat(waiting: Burst, burst: Burst): boolean {
  const [a, b] = [waiting.messages[0], burst.messages[0]];
  return waiting.watch.platform === burst.watch.platform && a?.chatId === b?.chatId && a?.accountId === b?.accountId;
}

function canJoin(waiting: Burst, burst: Burst): boolean {
  return waiting.watch === burst.watch && !waiting.dropped
    && waiting.messages.length + burst.messages.length <= MAX_MERGED_MESSAGES;
}

function splitByFiles(burst: Burst): Burst | null {
  if (!burst.watch.wantsFiles) return null;
  let files = 0;
  const cut = burst.messages.findIndex((message) => Boolean(message.fetchFile) && (files += 1) > MAX_BURST_FILES);
  if (cut < 0) return null;
  burst.whole ??= [...burst.messages];
  const messages = burst.messages.splice(cut);
  const isLater = (copy: IncomingChatMessage): boolean => messages.some(({ id }) => id === copy.id);
  const copies = burst.copies.filter(isLater);
  burst.copies = burst.copies.filter((copy) => !isLater(copy));
  return { ...burst, messages, copies };
}

let active: MessageTriggers | null = null;
const sourceListeners = new Set<() => void>();
let unsubscribe: (() => void) | null = null;

export function setActiveMessageTriggers(triggers: MessageTriggers | null): void {
  unsubscribe?.();
  active = triggers;
  unsubscribe = triggers?.onChange(() => { for (const listener of sourceListeners) listener(); }) ?? null;
  for (const listener of sourceListeners) listener();
}

export function deliverChatMessage(message: IncomingChatMessage): void {
  active?.deliver(message);
}

export function heardChats(platform: MessageSourcePlatform, account = ''): string[] {
  return active?.heardChats(platform, account) ?? [];
}

export function heardLineAccounts(): string[] {
  return active?.heardAccounts() ?? [];
}

let lineAccountsOff: readonly string[] = [];

export function getLineAccountsOff(): readonly string[] {
  return lineAccountsOff;
}

export function setLineAccountsOff(accounts: readonly string[]): void {
  if (accounts.join('\n') === lineAccountsOff.join('\n')) return;
  lineAccountsOff = [...accounts];
  sendToRenderer(IPC.FLOW_LINE_ACCOUNTS_OFF, lineAccountsOff);
}

export function onHeardChatsChanged(listener: () => void): () => void {
  sourceListeners.add(listener);
  return () => sourceListeners.delete(listener);
}
