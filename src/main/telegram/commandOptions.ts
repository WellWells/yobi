import type { Context } from 'grammy';
import type { ConversationFlavor } from '@grammyjs/conversations';
import type { PairingUserProfile } from './dmPolicy';
import type {
  AgentChatLine,
  AgentReplyContext,
  BotBuiltinCommandKey,
  BotRunKind,
  BotLlmDirectConfig,
  FlowExecutionResult,
  TelegramReplyTarget,
} from '../../shared/types';
import type { ResolvedBuiltinCommand, ResolvedProviderCommand } from '../providerCommands';
import type { LinkSiteFilter } from '../../shared/linkRecognition';
import type { BotCommandAccessMode } from '../../shared/botCommandAccess';
import { type PressedMessage } from './pressedMessage';
import type { GroupAdminDeps } from './groupAdmin';
import type { AccountAdminDeps } from './accountAdmin';
import type { InviteDeps } from './inviteAdmin';
import { type GroupChatLog } from './groupChatLog';
import type { StepProgress } from '../../shared/stepProgress';
import type { TelegramCallbackRouter } from './callbackRouter';
import { type BotRequestPace } from '../botRequestPace';
import type { BotMessageSent } from '../botBuiltinCommands';
import type { BotWork } from '../botChat/botWork';

export type TelegramContext = Context & ConversationFlavor<Context>;

export interface TelegramTaskRequest {
  command: string;
  prompt: string;
  targetUrl: string;
  replyTarget: TelegramReplyTarget;
  requesterName?: string;
  attachments?: string[];
  uploadFallback?: true;
  work: BotWork;
}

export interface TelegramBuiltinRequest {
  key: BotRunKind;
  input: string;
  targetUrl: string;
  replyTarget: TelegramReplyTarget;
  replyTo?: AgentReplyContext;
  recentChat?: AgentChatLine[];
  chatRecap?: true;
  modelNamed?: true;
  attachments?: string[];
  work: BotWork;
}

export interface TelegramAgentAnswerRequest {
  work: BotWork;
  answer: string;
  replyTarget: TelegramReplyTarget;
  sent: BotMessageSent;
}

export interface TelegramCommandOptions {
  imageToolsEnabled?: () => boolean;
  consumePairingCode: (
    code: string,
    user: PairingUserProfile,
  ) => { ok: boolean; reason?: string };
  isPairedUser: (userId: number) => boolean;
  isAdminUser: (userId: number) => boolean;
  allowGroupCommands: () => boolean;
  onTaskRequest: (request: TelegramTaskRequest) => Promise<{ taskId: string } | null>;
  onStatusRequest: () => string;
  onRestartApp?: () => void;
  getLlmDirect: () => BotLlmDirectConfig;
  onLog: (message: string) => void;
  getStrings: () => Record<string, string>;
  getBotUsername?: () => string;
  getProviderCommands: () => ResolvedProviderCommand[];
  getBuiltinCommands: () => ResolvedBuiltinCommand[];
  onBuiltinCommand?: (request: TelegramBuiltinRequest) => Promise<void>;
  canUseBuiltin?: (key: BotBuiltinCommandKey, userId: number, chatId: number) => Promise<boolean>;
  canUseDownloader?: (userId: number, chatId: number) => Promise<boolean>;
  canAnalyze?: (userId: number, chatId: number) => Promise<boolean>;
  linkSites?: () => LinkSiteFilter;
  canChat?: (userId: number, chatId: number) => Promise<boolean>;
  isFlowAdmin?: (userId: number, chatId: number) => Promise<boolean>;
  isBlocked?: (userId: number) => boolean;
  onPrivateChatOpened?: () => Promise<void>;
  isGroupPending?: (chatId: number) => boolean;
  onPendingGroupSeen?: (group: { id: number; type: 'group' | 'supergroup'; title?: string }) => void;
  groupAdmin?: GroupAdminDeps;
  accountAdmin?: AccountAdminDeps;
  invites?: InviteDeps;
  onUse?: (user: PairingUserProfile, chatId: number) => void;
  hasPendingAgentAsk?: (chatId: number, userId: number, sent?: BotMessageSent) => boolean;
  pendingAgentAskRunId?: (chatId: number, userId: number) => string | null;
  onAgentAnswer?: (request: TelegramAgentAnswerRequest) => Promise<void>;
  callbacks?: TelegramCallbackRouter;
  onDropAgentAsk?: (chatId: number, userId: number) => void;
  onNewConversation?: (chatId: number, userId: number) => Promise<boolean>;
  getFlowCommands?: () => Array<{
    flowId: string;
    command: string;
    description: string;
    inputVariable: string;
    access?: BotCommandAccessMode;
    allowedUserIds: string[];
  }>;
  onFlowCommand?: (
    flowId: string,
    inputVariable: string,
    input: string,
    userId: number,
    chatId: number,
    onProgress?: (progress: StepProgress) => void,
    messageId?: number,
    messageIsInput?: boolean,
    premium?: boolean,
    pressed?: PressedMessage,
  ) => Promise<{ taskId: string; result: Promise<FlowExecutionResult> }>;
  getBotToken?: () => string;
  getEffectiveTargetUrl?: () => string;
  getUploadFallbackUrl?: () => string;
  transcribe?: (file: string, signal: AbortSignal) => Promise<string>;
  getByokContextBudgetChars?: () => number;
  groupChat?: GroupChatLog;
  pace?: BotRequestPace;
}
