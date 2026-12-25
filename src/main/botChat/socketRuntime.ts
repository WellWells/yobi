import { BOT_PLATFORM_NAMES } from '../../shared/types';
import type { SocketBotAccountInfo, SocketBotPlatform, SocketBotRuntimeSnapshot, SocketBotRuntimeStatus } from '../../shared/types';
import { Mutex } from '../flow/lanes';
import { t } from '../i18n';
import { createBotRequestPace } from '../botRequestPace';
import { getErrorMessage } from '../telegram/errors';
import { BotConnectError, BotRetry, isFatalConnectError, type BotRetryTiming } from './botRetry';
import type { ChoicePress } from './buttons';
import { BotChatRouter } from './router';
import type { BotChatEvent, BotChatOutput, BotChatRouterDeps, BotPairingProfileInput } from './types';

export interface SocketBotOutgoing {
  text: string;
  files?: readonly string[];
  imageCompression?: string;
  required?: true;
  signal?: AbortSignal;
  pictures?: readonly string[];
  buttons?: ReadonlyArray<{ label: string; line: string; rowStart?: boolean }>;
  replyTo?: string;
}

type RouterOwned = 'platform' | 'output' | 'pace' | 'ownerCommands';

export interface SocketBotRuntimeDeps<E extends BotChatEvent> extends Omit<BotChatRouterDeps<E>, RouterOwned> {
  getEnabled: () => boolean;
  getSecrets: () => Record<string, string>;
  onRuntime: (snapshot: SocketBotRuntimeSnapshot) => void;
  pairWithoutCode?: (user: BotPairingProfileInput) => boolean;
  pendingAgentAskRunId?: (chatId: string, userId: string) => string | null;
  onAgentAskShown?: (chatId: string, userId: string, shown: { numbered: boolean }) => void;
  onPendingGroupAddressed?: (group: { chatId: string; title?: string }) => void;
  notePairingRequest?: (user: BotPairingProfileInput, group?: { title: string }) => Promise<boolean>;
}

export abstract class SocketBotRuntime<E extends BotChatEvent> {
  protected readonly router: BotChatRouter<E>;
  private readonly lock = new Mutex();
  private status: SocketBotRuntimeStatus = 'idle';
  private errorMessage = '';
  protected account: SocketBotAccountInfo | undefined;
  private currentSecrets = '';
  private loggedFailure = '';
  private readonly retry: BotRetry;
  private readonly addressedPending = new Set<string>();
  private connection = new AbortController();

  protected constructor(readonly platform: SocketBotPlatform, protected readonly deps: SocketBotRuntimeDeps<E>) {
    const {
      getEnabled: _enabled, getSecrets: _secrets, onRuntime: _runtime, pairWithoutCode: _pair,
      pendingAgentAskRunId: _pending, onAgentAskShown: _shown, onPendingGroupAddressed: _addressed,
      notePairingRequest, ...routerDeps
    } = deps;
    this.retry = new BotRetry({
      ...this.retryTiming(),
      connect: () => this.sync(true),
      isUp: () => this.isRunning(),
    });
    const output = this.output();
    const ownerCommands = this.ownerCommands();
    this.router = new BotChatRouter<E>({
      ...routerDeps,
      platform,
      pace: createBotRequestPace(),
      output,
      ...(ownerCommands ? { ownerCommands } : {}),
      ...(notePairingRequest ? {
        onPairingRequest: async (event: E) => {
          const inGroup = event.chatKind !== 'user';
          const displayName = await output.displayName(event).catch(() => undefined);
          const group = inGroup ? { title: (await output.groupName?.(event.chatId, event.chatKind).catch(() => undefined)) || event.chatId } : undefined;
          const told = await notePairingRequest({ userId: event.userId, ...(displayName ? { displayName } : {}) }, group).catch((err: unknown) => {
            deps.onLog(`[${platform}] could not record ${event.userId}'s request: ${err instanceof Error ? err.message : String(err)}`);
            return false;
          });
          if (told) this.onPairingRequestTold({ userId: event.userId, ...(displayName ? { displayName } : {}) }, group);
          if ((inGroup || output.quietStart) && !told) return;
          await output.reply(event, t(deps.getStrings(), this.pairingRequestedKey(inGroup)));
        },
      } : {}),
    });
  }

  protected abstract output(): BotChatOutput<E>;

  protected ownerCommands(): BotChatRouterDeps<E>['ownerCommands'] {
    return undefined;
  }

  protected onPairingRequestTold(_user: BotPairingProfileInput, _group?: { title: string }): void {}
  protected retryTiming(): BotRetryTiming {
    return {};
  }

  protected abstract connect(secrets: Record<string, string>, automatic: boolean): Promise<SocketBotAccountInfo>;
  protected abstract disconnect(): Promise<void>;

  protected get connectionSignal(): AbortSignal {
    return this.connection.signal;
  }

  abstract sendToChat(chatId: string, message: SocketBotOutgoing): Promise<void>;

  getSnapshot(): SocketBotRuntimeSnapshot {
    return {
      platform: this.platform,
      status: this.status,
      ...(this.errorMessage ? { errorMessage: this.errorMessage } : {}),
      ...(this.account ? { account: this.account } : {}),
      updatedAt: new Date().toISOString(),
    };
  }

  isRunning(): boolean {
    return this.status === 'running';
  }

  ready(): Promise<void> {
    return this.retry.ready();
  }

  async sendWhenReady(chatId: string, message: SocketBotOutgoing): Promise<void> {
    await this.ready();
    await this.sendToChat(chatId, message);
  }

  protected connectsSettled(): Promise<void> {
    return this.lock.runExclusive(async () => undefined);
  }

  async syncWithConfig(): Promise<void> {
    await this.sync(false);
  }

  private sync(automatic: boolean, anew = false): Promise<void> {
    return this.retry.track(this.lock.runExclusive(async () => {
      const secrets = this.deps.getSecrets();
      const complete = Object.values(secrets).every((value) => value.trim());
      if (!this.deps.getEnabled() || !complete) {
        this.retry.stop();
        this.loggedFailure = '';
        await this.stopInternal();
        this.errorMessage = this.deps.getEnabled() && !complete ? t(this.deps.getStrings(), 'bot.socket.credentialsRequired') : '';
        this.setStatus('idle');
        return;
      }
      const fingerprint = JSON.stringify(secrets);
      if (!anew && this.status === 'running' && this.currentSecrets === fingerprint) return;
      await this.stopInternal();
      if (!automatic) {
        this.errorMessage = '';
        this.setStatus('starting');
      }
      this.connection = new AbortController();
      try {
        this.account = await this.connect(secrets, automatic);
        this.currentSecrets = fingerprint;
        this.errorMessage = '';
        this.loggedFailure = '';
        this.retry.connected();
        this.setStatus('running');
        this.deps.onLog(`[${this.platform}] connected as ${this.account.name} (${this.account.id})`);
      } catch (err: unknown) {
        await this.endConnection().catch(() => undefined);
        this.wentDown(err);
      }
    }));
  }

  async reconnect(): Promise<void> {
    this.retry.stop();
    await this.sync(false, true);
  }

  async shutdown(): Promise<void> {
    await this.lock.runExclusive(async () => {
      this.retry.stop();
      await this.stopInternal();
      this.setStatus('idle');
    });
  }

  protected fail(message: string): void {
    void this.endConnection().catch(() => undefined);
    this.wentDown(new BotConnectError(message, { fatal: true }));
  }

  private wentDown(err: unknown): void {
    const fatal = isFatalConnectError(err);
    const detail = getErrorMessage(err);
    if (this.loggedFailure !== detail) this.deps.onLog(`[${this.platform}] ${detail}${fatal ? '' : ' — trying again'}`);
    this.loggedFailure = detail;
    this.currentSecrets = '';
    if (fatal) this.retry.stop();
    else this.retry.failed();
    const message = err instanceof BotConnectError
      ? err.message
      : t(this.deps.getStrings(), 'bot.runtime.unreachable', { platform: BOT_PLATFORM_NAMES[this.platform] });
    const status = fatal ? 'error' : 'reconnecting';
    if (this.status === status && this.errorMessage === message) return;
    this.errorMessage = message;
    this.setStatus(status);
  }

  private async stopInternal(): Promise<void> {
    this.currentSecrets = '';
    this.account = undefined;
    this.addressedPending.clear();
    this.router.images.clear();
    await this.endConnection().catch((err: unknown) => {
      this.deps.onLog(`[${this.platform}] disconnect failed: ${err instanceof Error ? err.message : String(err)}`);
    });
  }

  private async endConnection(): Promise<void> {
    this.connection.abort(new Error(`${BOT_PLATFORM_NAMES[this.platform]} bot is not running`));
    await this.disconnect();
  }

  private setStatus(next: SocketBotRuntimeStatus): void {
    this.status = next;
    this.deps.onRuntime(this.getSnapshot());
  }

  protected dispatch(event: E): void {
    if (event.chatKind !== 'user' && this.deps.isGroupPending?.(event.chatId)) {
      if (!event.mentionsBot) return;
      if (!this.addressedPending.has(event.chatId)) {
        this.addressedPending.add(event.chatId);
        void this.notePendingGroup(event.chatId);
      }
    }
    void this.router.dispatch([event]);
  }

  private async notePendingGroup(chatId: string): Promise<void> {
    const title = await this.router.groupTitle(chatId).catch(() => undefined);
    this.deps.onPendingGroupAddressed?.({ chatId, ...(title ? { title } : {}) });
  }

  protected dispatchButtonLine(event: E): Promise<void> {
    return this.router.dispatchButtonLine(event);
  }

  protected dispatchAnswer(event: E, { text, waits }: Extract<ChoicePress, { kind: 'answer' }>): Promise<void> {
    return this.router.dispatchAnswer({ ...event, text }, () => waits(this.pendingRunId(event)));
  }

  protected pendingRunId(event: E): string | null {
    return this.deps.pendingAgentAskRunId?.(event.chatId, event.userId) ?? null;
  }

  async pairWithoutCode(user: BotPairingProfileInput): Promise<'paired' | 'alreadyPaired' | 'failed'> {
    const userId = (user.userId ?? '').trim();
    if (!userId || !this.deps.pairWithoutCode) return 'failed';
    if (!this.deps.pairWithoutCode({ ...user, userId })) return 'alreadyPaired';
    this.deps.onLog(`[${this.platform}] ${userId} paired by the owner, without a code`);
    if (this.isRunning()) {
      void (async () => {
        await this.sendToChat(userId, { text: await this.approvalText(userId) });
      })().catch((err: unknown) => this.deps.onLog(`[${this.platform}] could not tell ${userId} they were let in: ${err instanceof Error ? err.message : String(err)}`));
    }
    return 'paired';
  }

  protected pairingRequestedKey(inGroup: boolean): string {
    return inGroup ? 'bot.socket.groupPairingRequested' : 'bot.socket.pairingRequested';
  }

  protected async approvalText(userId: string): Promise<string> {
    return `${t(this.deps.getStrings(), 'bot.socket.approved')}\n\n${await this.router.helpText(userId)}`;
  }
}
