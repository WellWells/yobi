import type { BrowserWindow } from 'electron';
import type {
  CaptureFormat, CardTheme, FlowButton, FlowExecutionLog, MarkdownCapturePayload,
  ShareExpire, ShareSettings, SocketBotPlatform,
} from '../../shared/types';
import type { SocketBotOutgoing } from '../botChat/socketRuntime';
import type { ResearchProgress } from '../../shared/researchProgress';
import type { SearchAsker } from '../search/types';
import type { RecipientDirectory } from '../../shared/botRecipients';
import type { StepProgress } from '../../shared/stepProgress';
import type { TurnStockChart } from '../../shared/stockChart';
import type { TurnWeatherChart } from '../../shared/weatherChart';
import type { TurnWidget } from '../../shared/widgets/turnWidgets';
import type { LineCarouselItem } from '../line/pickCarousel';
import type { LineFlowMenu } from '../line/flowMenu';
import type { TelegramStickerApi } from '../stickerStore/telegramSet';

export interface KeptFlowIds {
  flowIds: string[];
  stepIds: string[];
}

export type LogCallback = (log: FlowExecutionLog) => void;

export interface SaveHistoryInfo {
  prompt: string;
  response: string;
  providerLabel: string;
}

export interface FlowExecutorDeps {
  onDisplayText?: (text: string) => void;
  getWorkerWin: () => BrowserWindow | null;
  onStepOutput?: (fields: Record<string, string>) => void;
  onResearchProgress?: (progress: ResearchProgress) => void;
  onStockChart?: (chart: TurnStockChart) => void;
  onWeatherChart?: (chart: TurnWeatherChart) => void;
  onWidget?: (widget: TurnWidget) => void;
  drawsWidgets?: boolean;
  researchAsker?: SearchAsker;
  onStepProgress?: (progress: StepProgress) => void;
  onMaybeDelivered?: (maybe: boolean) => void;
  ensureWorkerWin?: () => Promise<BrowserWindow | null>;
  getTargetUrl: () => string;
  getResponseTimeoutMs?: () => number;
  onSaveHistory?: (info: SaveHistoryInfo) => Promise<void>;
  sendTelegramMessage?: (chatId: number, text: string, extras?: BotSendExtras) => Promise<void>;
  deleteTelegramMessage?: (chatId: number, messageId: number) => Promise<boolean>;
  telegramStickers?: () => TelegramStickerApi;
  getPairedUsers?: () => Array<{ userId: number; username?: string; firstName?: string }>;
  imageRelayId?: (source: string) => string | null;
  sendImageRelay?: (source: string, files: readonly string[], compression?: string, signal?: AbortSignal) => Promise<void>;
  sendLineMessage?: (userId: string, text: string) => Promise<void>;
  sendLineImage?: (userId: string, imageUrl: string) => Promise<void>;
  sendLineVideo?: (userId: string, videoUrl: string, previewUrl: string) => Promise<void>;
  sendLineCarousel?: (userId: string, items: readonly LineCarouselItem[], altText: string) => Promise<void>;
  sendLineMenu?: (userId: string, menu: LineFlowMenu) => Promise<void>;
  getLinePairedUsers?: () => Array<{ userId: string; displayName?: string }>;
  sendSocketBot?: (platform: SocketBotPlatform, chatId: string, message: FlowBotMessage) => Promise<void>;
  getSocketBotPairedUsers?: (platform: SocketBotPlatform) => Array<{ userId: string; displayName?: string }>;
  lineAccount?: (arg: string) => Promise<{ id: string; name: string; signedOut?: true; ended?: true } | null>;
  getBotRecipients?: () => Promise<RecipientDirectory>;
  captureMarkdown?: (
    payload: MarkdownCapturePayload,
    format: CaptureFormat,
    background: string,
    options?: {
      fileName?: string;
      showProvider?: boolean;
      showTimestamp?: boolean;
      showPrompt?: boolean;
      showContent?: boolean;
      cardTheme?: CardTheme;
      width?: number;
      margin?: number;
      cardOpacity?: number;
      pixelRatio?: number;
      zip?: boolean;
      signal?: AbortSignal;
    },
  ) => Promise<string>;
  captureScreen?: (format: 'png' | 'jpg', targetDir?: string) => Promise<string>;
  getShareSettings?: () => ShareSettings;
  createShareLink?: (
    markdown: string,
    opts: { expire: ShareExpire; burnAfterReading: boolean },
  ) => Promise<{ url: string; deleteUrl: string }>;
  sendTelegramFile?: (
    chatId: number,
    filePath: string,
    sendAs: TelegramSendAs,
    caption?: string,
    authorizedPaths?: string[],
    extras?: BotSendExtras,
  ) => Promise<void>;
  editTelegramVideo?: (
    chatId: number,
    messageId: number,
    filePath: string,
    caption?: string,
    authorizedPaths?: string[],
    extras?: BotSendExtras,
  ) => Promise<void>;
  editTelegramText?: (chatId: number, messageId: number, text: string, extras?: BotSendExtras) => Promise<void>;
  sendTelegramAlbum?: (
    chatId: number,
    filePaths: string[],
    caption?: string,
    authorizedPaths?: string[],
    replyTo?: number,
    imageCompression?: string,
    asFiles?: boolean,
  ) => Promise<void>;
  telegramSendersUntil?: (signal: AbortSignal) => TelegramSenders;
}

export type TelegramSenders = Pick<
  FlowExecutorDeps,
  'sendTelegramMessage' | 'sendTelegramFile' | 'editTelegramVideo' | 'editTelegramText' | 'sendTelegramAlbum'
>;

export type TelegramSendAs = 'photo' | 'document' | 'auto' | 'video' | 'audio';

export interface FlowBotMessage extends SocketBotOutgoing {
  picked?: true;
}

export interface BotSendExtras {
  imageCompression?: string;
  buttons?: {
    flowId: string;
    userId?: number;
    items: FlowButton[];
  };
  replyTo?: number;
  whole?: boolean;
}
