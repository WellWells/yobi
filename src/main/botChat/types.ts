import type { BotCommandAccessMode } from '../../shared/botCommandAccess';
import type { LinkSiteFilter } from '../../shared/linkRecognition';
import type { AgentReplyContext, BotBuiltinCommandKey, BotLlmDirectConfig, BotPlatform, BotRunKind, FlowExecutionResult } from '../../shared/types';
import type { BotBuiltinRunRequest, BotBuiltinRunResult, BotMessageSent } from '../botBuiltinCommands';
import type { ByokCommandDef } from '../byokCommands';
import type { ResolvedBuiltinCommand, ResolvedProviderCommand } from '../providerCommands';
import type { BotRequestPace } from '../botRequestPace';
import type { ImageReply, ImageSource } from './imageCommands';
import type { RemoteImage } from './imageAttachments';
import type { RunProgressBoard } from './runProgress';

export type BotChatKind = 'user' | 'group' | 'room';

export interface BotChatEvent {
  userId: string;
  chatId: string;
  chatKind: BotChatKind;
  text: string;
  mentionsBot: boolean;
  imageScope?: string;
  imageThread?: string;
  imageRoot?: string;
  imageReply?: boolean;
  imageSources?: ImageSource[];
  imageFiles?: RemoteImage[];
  imageOnly?: boolean;
  imageMissing?: boolean;
  imageUnavailable?: boolean;
  fromMenu?: boolean;
  sentAt?: number;
  redelivered?: true;
  callsOff?: true;
}

export interface BotFlowCommandDef {
  flowId: string;
  command: string;
  description: string;
  inputVariable: string;
  access?: BotCommandAccessMode;
  allowedUserIds: string[];
}

export type BotFlowCommandResult = Pick<FlowExecutionResult, 'success' | 'error' | 'displayError' | 'aborted' | 'displayText' | 'finalOutput' | 'toAgent'>;

export interface BotPairingProfileInput {
  userId: string;
  displayName?: string;
}

export interface BotChatOutput<E extends BotChatEvent> {
  sendImage?: (event: E, message: ImageReply) => Promise<void>;
  reply: (event: E, text: string, signal?: AbortSignal) => Promise<void>;
  push: (event: E, text: string, signal?: AbortSignal) => Promise<void>;
  quietStart?: boolean;
  pairingCodes?: false;
  commandNote?: () => string;
  listsOwnerCommand?: (name: string, userId: string) => boolean;
  pushResult: (event: E, result: BotBuiltinRunResult, signal?: AbortSignal) => Promise<boolean>;
  belowQuestion?: (event: E) => boolean;
  displayName: (event: E) => Promise<string | undefined>;
  groupName?: (chatId: string, chatKind: BotChatKind) => Promise<string | undefined>;
  replyRef?: (event: E) => string | undefined;
  agentContext?: (event: E, input: string) => Promise<BotAgentContext>;
  agentMedia?: (event: E, targetUrl: string, signal: AbortSignal) => Promise<BotAgentMedia | null>;
  runStatus?: (event: E, board: RunProgressBoard) => BotRunStatusHandle | null;
}

export type BotAgentContext = Pick<BotBuiltinRunRequest, 'replyTo' | 'recentChat' | 'chatRecap'>;

export type BotRunExtras = Pick<BotBuiltinRunRequest, 'modelNamed' | 'attachments'> & BotAgentContext;

export interface BotRunStatusHandle {
  close: () => void;
}

export interface BotAgentMedia {
  refusal?: string;
  attachments: string[];
  targetUrl: string;
  replyTo?: AgentReplyContext;
  failureText?: string;
  dispose: () => Promise<void>;
}

export interface BotChatRouterDeps<E extends BotChatEvent> {
  platform: BotPlatform;
  imageToolsEnabled?: () => boolean;
  output: BotChatOutput<E>;
  isPairedUser: (userId: string) => boolean;
  consumePairingCode: (code: string, user: BotPairingProfileInput) => { ok: boolean; reason?: string };
  onLog: (message: string) => void;
  getStrings: () => Record<string, string>;
  getLlmDirect: () => BotLlmDirectConfig;
  getProviderCommands: () => ResolvedProviderCommand[];
  getBuiltinCommands: () => ResolvedBuiltinCommand[];
  onBuiltinCommand: (key: BotRunKind, input: string, targetUrl: string, chatId: string, userId: string, run?: BotRunExtras) => Promise<BotBuiltinRunResult>;
  canUseBuiltin?: (key: BotBuiltinCommandKey, chatId: string, userId: string) => Promise<boolean>;
  canUseDownloader?: (chatId: string, userId: string) => Promise<boolean>;
  canAnalyze?: (chatId: string, userId: string) => Promise<boolean>;
  linkSites?: () => LinkSiteFilter;
  canChat?: (chatId: string, userId: string) => Promise<boolean>;
  isFlowAdmin?: (chatId: string, userId: string) => Promise<boolean>;
  isBlocked?: (userId: string) => boolean;
  pace?: BotRequestPace;
  isGroupPending?: (chatId: string) => boolean;
  onGroupJoined?: (group: { chatId: string; chatKind: 'group' | 'room'; title?: string }) => void;
  onUse?: (user: { userId: string; displayName?: string }, chatId: string) => void;
  onGroupSeen?: (group: { chatId: string; chatKind: 'group' | 'room'; title?: string }) => void;
  onGroupLeft?: (chatId: string) => void;
  ownerCommands?: Record<string, ((event: E) => Promise<void>) | undefined>;
  onPairingRequest?: (event: E) => Promise<void>;
  groupPairingRequests?: boolean;
  groupCommands?: boolean;
  onCodePaired?: (code: string, userId: string) => void;
  onAgentAnswer: (answer: string, chatId: string, userId: string) => Promise<BotBuiltinRunResult | null>;
  hasPendingAgentAsk: (chatId: string, userId: string, sent?: BotMessageSent) => boolean;
  onAgentAskDelivered?: (chatId: string, userId: string) => void;
  onDropAgentAsk: (chatId: string, userId: string) => void;
  onNewConversation: (chatId: string, userId: string) => Promise<boolean>;
  getFlowCommands?: () => BotFlowCommandDef[];
  getByokCommands?: () => ByokCommandDef[];
  onFlowCommand?: (
    flowId: string,
    inputVariable: string,
    input: string,
    userId: string,
    chatId: string,
    messageId?: string,
  ) => Promise<{ taskId: string; result: Promise<BotFlowCommandResult> }>;
}
