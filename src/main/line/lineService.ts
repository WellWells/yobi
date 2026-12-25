import { join } from 'node:path';
import type { ChangeGate, SendGate } from './approvedSend';
import type { EncryptedHandle } from './cipherDb';
import { LineError, isLineError } from './errors';
import { PcBacking, type LineBacking, type OpenedDb } from './lineBacking';
import { inspectStorage, locateLinePaths, type InspectResult, type LocateResult } from './locator';
import { LineReader } from './reader';
import { checkSendInput, sendText, type SendDeps } from './lineSend';
import { sourceKeyPicker, withStoredKeyColumns } from './lineSendNative';
import { prepareFiles, prepareVoiceFiles } from './lineSendFilePrep';
import { sendFiles, type SendFilesPlan } from './lineSendFiles';
import { checkReplyId } from './lineSendReply';
import { trackLineSend } from './sentMessages';
import type { SendPlan } from './lineSendText';
import { nativeAction, nativeDownloadFile, nativeSend, nativeSendFile, nativeSendKeys, nativeSquareFetch, nativeTimeline } from './nativeLineCore';
import { runTimeline, timelineChat, type TimelineCall, type TimelineReply } from './lineTimeline';
import type { TimelineHost } from './lineTimelineRun';
import { pollChat, type PollHost } from './linePolls';
import { nativeCommand, nativePoll } from './nativeAccountCalls';
import { isCommunityChat, type CommandHost } from './lineCommandHost';
import { reactInCommunity, sendCommunityFiles, sendCommunityText, unsendInCommunity } from './lineOpenChat';
import type { NativeClientEnv, NativeOutcome } from './nativeContract';
import { reactToMessage, unsendMessage, type ActionPlan, type ReactOptions, type UnsendOptions } from './lineAction';
import { runDownload } from './lineDownload';
import { downloadChatMessage, type MessageDownloadRequest } from './lineMessageDownload';
import type { DownloadQuery, DownloadResult, PreviewQuery, PreviewResult } from './lineMediaRows';
import { runPreview } from './linePreview';
import type { SquareMessage } from './lineSquare';
import { connectSquare, type SquareCaller } from './lineSquareServer';
import { adaptMessage } from './nativeMessageAdapt';
import type { LineStatusReport } from './lineStatus';

export interface SendRequest {
  to: string;
  text: string;
  dryRun: boolean;
  allowDuplicate?: boolean;
  replyTo?: string;
  mention?: readonly string[];
  mentionAll?: boolean;
  authorize?: SendGate;
  signal?: AbortSignal;
  notify?: (note: string) => void;
  tokens?: () => Promise<string[]>;
}

export interface SendFilesRequest {
  to: string;
  files: readonly string[];
  authorize?: SendGate;
  signal?: AbortSignal;
  text?: string;
  asFile?: boolean;
  asVoice?: boolean;
  dryRun: boolean;
  allowDuplicate?: boolean;
  replyTo?: string;
  album?: boolean;
  notify?: (note: string) => void;
  tokens?: () => Promise<string[]>;
}

export interface LineServiceLike {
  locate(): Promise<LocateResult>;
  inspect(): Promise<InspectResult>;
  getReader(options?: { scan?: boolean }): Promise<LineReader>;
  send(req: SendRequest): Promise<SendPlan>;
  sendFiles?(req: SendFilesRequest): Promise<SendFilesPlan>;
  react?(req: ReactOptions): Promise<ActionPlan>;
  unsend?(req: UnsendOptions): Promise<ActionPlan>;
  download(q: DownloadQuery): Promise<DownloadResult[]>;
  preview(q: PreviewQuery): Promise<PreviewResult[]>;
  connectSquare?(): Promise<SquareCaller>;
  readonly nativeLogin?: boolean;
  fetchOpenChat?(chatId: string): Promise<string[]>;
  saveReplies?(replies: SquareMessage[], removed: Record<string, string>): void;
  status(): Promise<LineStatusReport>;
  stoppedNotes?(): Promise<string[]>;
  timelineHost?(): TimelineHost;
  pollHost?(): PollHost;
  commandHost?(): CommandHost;
  beginCall?(): void;
  endCall?(): void;
}

async function downloadsFolder(): Promise<{ dir: string; record: (files: string[]) => Promise<void> }> {
  const { recordDownloads, yobiDownloadsDir } = await import('../downloadsCache');
  return { dir: yobiDownloadsDir(), record: (files) => recordDownloads(files) };
}

export class LineService implements LineServiceLike {
  private opened: OpenedDb | null = null;
  private reader: LineReader | null = null;
  private opening: Promise<LineReader> | null = null;
  private users = 0;
  private unsaved: { replies: SquareMessage[]; removed: Record<string, string> } | null = null;
  private saving: Promise<void> = Promise.resolve();

  readonly connectSquare: () => Promise<SquareCaller>;

  constructor(private readonly backing: LineBacking = new PcBacking()) {
    this.connectSquare = () => connectSquare({
      tokens: () => this.backing.tokens(), clientEnv: this.clientEnv(), fetch: nativeSquareFetch, source: this.backing.coreSource(),
    });
  }

  get nativeLogin(): boolean {
    return this.backing.kind === 'native';
  }

  async fetchOpenChat(chatId: string): Promise<string[]> {
    if (!this.backing.fetchOpenChat) return [];
    if (this.users > 1) return [openChatNotRead('another tool call is reading this account\'s history')];
    await this.release();
    try {
      return await this.backing.fetchOpenChat(chatId);
    } catch (err) {
      const why = isLineError(err) ? `${err.code}: ${err.message}` : err instanceof Error ? err.message : String(err);
      return [openChatNotRead(adaptMessage(why))];
    }
  }

  async locate(): Promise<LocateResult> {
    await this.storageAllowed();
    return locateLinePaths();
  }

  async inspect(): Promise<InspectResult> {
    await this.storageAllowed();
    const loc = await locateLinePaths();
    if (!loc.dataDir) throw new LineError('DB_NOT_FOUND', 'LINE data directory not found on this machine.');
    return inspectStorage(loc.dataDir);
  }

  private async storageAllowed(): Promise<void> {
    if (this.backing instanceof PcBacking) await this.backing.allowed();
  }

  async getReader(options: { scan?: boolean } = {}): Promise<LineReader> {
    if (this.reader) return this.reader;
    if (this.backing.kind !== 'native') return this.openReader(options);
    this.opening ??= this.openReader(options).finally(() => {
      this.opening = null;
    });
    return this.opening;
  }

  private async openReader(options: { scan?: boolean }): Promise<LineReader> {
    await this.saving;
    const opened = await this.backing.open({ scan: options.scan !== false });
    this.opened = opened;
    this.reader = new LineReader(opened.handle.queryable, () => {
      if (this.opened !== opened) return;
      void this.release();
      this.backing.forget();
    });
    return this.reader;
  }

  async status(): Promise<LineStatusReport> {
    return this.backing.status(() => this.cachedReader());
  }

  private async cachedReader(): Promise<LineReader | null> {
    try {
      return await this.getReader({ scan: false });
    } catch (err) {
      if (isLineError(err) && err.code === 'NO_KEY_DECRYPTED') return null;
      throw err;
    }
  }

  async stoppedNotes(): Promise<string[]> {
    return this.backing.stoppedNotes();
  }

  beginCall(): void {
    this.users += 1;
  }

  endCall(): void {
    if (this.backing.kind !== 'native') return;
    this.users = Math.max(0, this.users - 1);
    if (this.users > 0) return;
    const freed = this.release();
    const kept = this.unsaved;
    this.unsaved = null;
    if (kept) this.saving = freed.then(() => this.keepReplies(kept)).catch((err: unknown) => console.warn(`[line] could not keep thread replies: ${isLineError(err) ? err.code : 'ERROR'}`));
  }

  saveReplies(replies: SquareMessage[], removed: Record<string, string>): void {
    if (this.backing.kind !== 'native') return;
    this.unsaved = { replies: [...(this.unsaved?.replies ?? []), ...replies], removed: { ...this.unsaved?.removed, ...removed } };
  }

  private async keepReplies(kept: { replies: SquareMessage[]; removed: Record<string, string> }): Promise<void> {
    await nativeCommand({ op: 'save_replies', ...this.backing.coreSource(), params: {}, ...kept });
  }

  async send(req: SendRequest): Promise<SendPlan> {
    checkSendInput(req.text, req.replyTo);
    const reader = await this.getReader();
    if (inCommunity(reader, req.to)) return trackLineSend(() => sendCommunityText(this.commandHost(req.tokens), req));
    const { deps, close } = await this.sendDeps(req.tokens);
    try {
      return await trackLineSend(() => sendText(reader, req.to, req.text, {
        dryRun: req.dryRun, allowDuplicate: req.allowDuplicate, replyTo: req.replyTo, mention: req.mention, mentionAll: req.mentionAll, notify: req.notify, authorize: req.authorize, signal: req.signal,
      }, deps));
    } finally {
      close();
    }
  }

  async react(req: ReactOptions): Promise<ActionPlan> {
    const reader = await this.getReader();
    if (inCommunity(reader, req.to)) return reactInCommunity(this.commandHost(), req);
    const { deps, close } = await this.sendDeps();
    try {
      return await reactToMessage(reader, req, { ...deps, nativeAction: (action) => this.heard(nativeAction(action)) });
    } finally {
      close();
    }
  }

  async unsend(req: UnsendOptions): Promise<ActionPlan> {
    const reader = await this.getReader();
    if (inCommunity(reader, req.to)) return unsendInCommunity(this.commandHost(), req);
    const { deps, close } = await this.sendDeps();
    try {
      return await unsendMessage(reader, req, { ...deps, nativeAction: (action) => this.heard(nativeAction(action)) });
    } finally {
      close();
    }
  }

  private clientEnv(): NativeClientEnv {
    const dataDir = this.opened?.dataDir;
    return dataDir ? { dataDir } : {};
  }

  async sendFiles(req: SendFilesRequest): Promise<SendFilesPlan> {
    if (req.text) checkSendInput(req.text, req.replyTo);
    else if (req.replyTo !== undefined) checkReplyId(req.replyTo);
    const reader = await this.getReader();
    if (inCommunity(reader, req.to)) return trackLineSend(() => sendCommunityFiles(this.commandHost(req.tokens), req));
    const files = req.asVoice === true
      ? await prepareVoiceFiles(req.files, req.allowDuplicate === true)
      : await prepareFiles(req.files, req.asFile === true, req.allowDuplicate === true, (await import('./lineImageCodec')).electronImageCodec, req.notify);
    const { deps, close } = await this.sendDeps(req.tokens);
    try {
      return await trackLineSend(() => sendFiles(reader, req.to, {
        files, dryRun: req.dryRun, allowDuplicate: req.allowDuplicate, text: req.text, replyTo: req.replyTo, album: req.album, notify: req.notify, authorize: req.authorize, signal: req.signal,
      }, deps));
    } finally {
      close();
    }
  }

  private async heard<T extends { outcome: NativeOutcome }>(answer: Promise<T>): Promise<T> {
    const result = await answer;
    await this.backing.answered?.(result.outcome);
    return result;
  }

  private async candidates(scan: () => Promise<string[]>): Promise<string[]> {
    try {
      return await scan();
    } catch (err) {
      if (isLineError(err) && err.code === 'TOKEN_NOT_FOUND') await this.backing.answered?.('auth');
      throw err;
    }
  }

  private async sendDeps(tokens?: () => Promise<string[]>): Promise<{ deps: SendDeps; close: () => void }> {
    const opened = this.opened;
    if (!opened) throw new LineError('DB_UNREADABLE', 'the LINE database is not open');
    const storeDir = await this.backing.sendStoreDir();
    const verifyHandles: EncryptedHandle[] = [];
    const native = this.backing.kind === 'native';
    const deps: SendDeps = {
      tokens: () => this.candidates(tokens ?? (() => this.backing.tokens())),
      nativeKeys: native ? sourceKeyPicker : withStoredKeyColumns(nativeSendKeys),
      nativeDryRun: nativeSend,
      nativeSend: (req) => this.heard(nativeSend(req)),
      nativeSendFile: (req) => this.heard(nativeSendFile(req)),
      now: () => Date.now(),
      storeDir,
      clientEnv: () => this.clientEnv(),
      coreSource: () => this.backing.coreSource(),
      ...(native ? {} : {
        verifyReader: () => {
          const handle = opened.reopen();
          verifyHandles.push(handle);
          return new LineReader(handle.queryable);
        },
      }),
    };
    return { deps, close: () => verifyHandles.forEach((handle) => handle.close()) };
  }

  async openFresh(options: { scan?: boolean } = {}): Promise<{ reader: LineReader; close: () => void }> {
    if (this.backing.kind === 'native') {
      await this.saving;
      const lend = await this.backing.open({ scan: options.scan !== false });
      return { reader: new LineReader(lend.handle.queryable), close: () => giveBack(lend) };
    }
    await this.getReader(options);
    const opened = this.opened;
    if (!opened) throw new LineError('DB_UNREADABLE', 'the LINE database is not open');
    const handle = opened.reopen();
    return { reader: new LineReader(handle.queryable), close: () => handle.close() };
  }

  async timeline(call: TimelineCall, mayGo?: ChangeGate): Promise<TimelineReply> {
    const reader = await this.getReader();
    return runTimeline(reader, call, { nativeTimeline, clientEnv: () => this.clientEnv(), fresh: () => this.openFresh(), coreSource: () => this.backing.coreSource(), mayGo });
  }

  timelineHost(): TimelineHost {
    return {
      run: (call, mayGo) => this.timeline(call, mayGo),
      chat: async (arg, write, tool) => timelineChat(await this.getReader(), arg, write, tool),
      storeDir: () => this.backing.sendStoreDir(),
      downloads: () => downloadsFolder(),
      exePath: process.execPath,
      now: () => Date.now(),
      pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    };
  }

  pollHost(): PollHost {
    return {
      chat: async (arg, write, tool) => pollChat(await this.getReader(), arg, write, tool),
      names: async () => Object.fromEntries((await this.getReader()).access().contacts()),
      credentials: async () => {
        const { reader, close } = await this.openFresh();
        let ownMid: string;
        try {
          ownMid = reader.myMid();
        } finally {
          close();
        }
        return { ownMid, tokens: await this.backing.tokens() };
      },
      source: () => this.backing.coreSource(),
      clientEnv: () => this.clientEnv(),
      poll: nativePoll,
      storeDir: () => this.backing.sendStoreDir(),
      now: () => Date.now(),
      pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    };
  }

  commandHost(tokens?: () => Promise<string[]>): CommandHost {
    return {
      source: async () => {
        await this.getReader();
        if (!this.opened) throw new LineError('DB_UNREADABLE', 'the LINE database is not open');
        return this.opened.core;
      },
      tokens: () => this.candidates(tokens ?? (() => this.backing.tokens())),
      ownId: async () => {
        const { account } = this.backing.coreSource();
        if (account) return account;
        const { reader, close } = await this.openFresh();
        try {
          return reader.myMid();
        } finally {
          close();
        }
      },
      command: nativeCommand,
    };
  }

  databasePath(): string | null {
    return this.opened?.dbPath ?? this.backing.databasePath();
  }

  async download(q: DownloadQuery): Promise<DownloadResult[]> {
    const reader = await this.getReader();
    const folder = await downloadsFolder();
    return runDownload(reader.mediaSource(), q, {
      tokens: () => this.backing.tokens(),
      nativeDownloadFile,
      clientEnv: () => this.clientEnv(),
      now: () => Date.now(),
      pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      dir: folder.dir,
      record: folder.record,
      exePath: process.execPath,
      coreSource: () => this.backing.coreSource(),
    });
  }

  async downloadMessage(req: MessageDownloadRequest): Promise<DownloadResult> {
    const { reader, close } = await this.openFresh();
    try {
      return await downloadChatMessage(reader, req, {
        nativeDownloadFile,
        clientEnv: () => this.clientEnv(),
        now: () => Date.now(),
        pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        exePath: process.execPath,
        coreSource: () => this.backing.coreSource(),
      });
    } finally {
      close();
    }
  }

  async preview(q: PreviewQuery): Promise<PreviewResult[]> {
    const reader = await this.getReader();
    const folder = await downloadsFolder();
    return runPreview(reader.mediaSource(), q, {
      dir: join(folder.dir, 'previews'),
      record: folder.record,
      fetch: {
        nativeDownloadFile,
        clientEnv: () => this.clientEnv(),
        exePath: process.execPath,
        coreSource: () => this.backing.coreSource(),
        pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      },
    });
  }

  private release(): Promise<void> {
    const opened = this.opened;
    this.opened = null;
    this.reader = null;
    return opened ? giveBack(opened) : Promise.resolve();
  }

  reset(): void {
    if (this.backing.kind !== 'native' || this.users === 0) void this.release();
    this.backing.forget();
  }
}

function inCommunity(reader: LineReader, to: string): boolean {
  return isCommunityChat(reader.resolveChatInfo(to, true).type);
}

function openChatNotRead(why: string): string {
  return `note: could not read this open chat from LINE (${why}); showing what was read before`;
}

function giveBack(opened: OpenedDb): Promise<void> {
  return opened.release().catch(() => undefined);
}
