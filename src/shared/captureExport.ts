import { fillTemplate } from './fillTemplate';
import { SHARE_EXPIRE_VALUES } from './shareExpire';
import { CAPTURE_PALETTES, captureBackgroundStyleOf } from './capturePalettes';
import type { CaptureBackgroundStyle } from './capturePalettes';
import type { ShareExpire, ShareExpireCache } from './shareExpire';
import type { CaptureChart } from './turnCharts';
import type { Theme } from './themes';
import type { MarkdownLabels } from './markdownLabels';
import type { ByokProviderType } from './byok';

export type CaptureFormat = 'png' | 'webp' | 'pdf';
export type CaptureMode = 'save' | 'copy';
export type CardTheme = 'light' | 'dark';

export type CardLayout = 'document' | 'bubble';

export type CaptureRange = 'all' | 'last';

export const CAPTURE_WIDTHS = [720, 1000, 1200] as const;

export const CAPTURE_WIDTH_LABEL_KEYS: Record<number, string> = {
  720: 'capture.size.phone',
  1000: 'capture.size.standard',
  1200: 'capture.size.wide',
};

export function captureWidthLabelKey(width: number): string {
  return CAPTURE_WIDTH_LABEL_KEYS[width] ?? 'capture.size.standard';
}

export function snapCaptureWidth(width: number): number {
  if (!Number.isFinite(width)) return DEFAULT_CAPTURE_WIDTH;
  return CAPTURE_WIDTHS.reduce((best, value) =>
    Math.abs(value - width) < Math.abs(best - width) ? value : best);
}

export const DEFAULT_CAPTURE_MARGIN = 40;
export const MAX_CAPTURE_MARGIN = 120;
export const CAPTURE_MARGIN_STEP = 10;
export const CAPTURE_MARGIN_MARKS = [0, 40, 80, 120] as const;

export function clampCaptureMargin(margin: unknown): number {
  const value = typeof margin === 'number' ? margin : Number.NaN;
  if (!Number.isFinite(value)) return DEFAULT_CAPTURE_MARGIN;
  return Math.max(0, Math.min(MAX_CAPTURE_MARGIN, Math.round(value)));
}

export const MIN_CARD_OPACITY = 40;
export const MAX_CARD_OPACITY = 100;
export const CARD_OPACITY_STEP = 5;
export const CARD_OPACITY_MARKS = [40, 60, 80, 100] as const;
export const DEFAULT_CARD_OPACITY = 95;

export function clampCardOpacity(opacity: unknown): number {
  const value = typeof opacity === 'number' ? opacity : Number.NaN;
  if (!Number.isFinite(value)) return DEFAULT_CARD_OPACITY;
  return Math.max(MIN_CARD_OPACITY, Math.min(MAX_CARD_OPACITY, Math.round(value)));
}

export const DEFAULT_CAPTURE_WIDTH = 1000;
export const MIN_CAPTURE_WIDTH = 600;
export const MAX_CAPTURE_WIDTH = 1200;

export const MAX_CAPTURE_ENCODED_HEIGHT = 16_383;

export function printPageSlack(logicalHeight: number): number {
  const height = Math.max(0, logicalHeight);
  return Math.ceil((height + Math.ceil(height * 0.01) + 8) / 8) * 8 - height;
}

export interface CaptureHeightVerdict {
  ok: boolean;
  encodedHeight: number;
  limit: number;
  suggestedWidth: number | null;
}

export function checkCaptureHeight(
  format: CaptureFormat,
  logicalHeight: number,
  pixelRatio: number,
  width: number,
): CaptureHeightVerdict {
  const ratio = Number.isFinite(pixelRatio) && pixelRatio >= 1 ? pixelRatio : 1;
  const encodedHeight = Math.ceil(Math.max(0, logicalHeight) * ratio);
  const limit = MAX_CAPTURE_ENCODED_HEIGHT;
  if (format === 'pdf' || encodedHeight <= limit) {
    return { ok: true, encodedHeight, limit, suggestedWidth: null };
  }
  return {
    ok: false,
    encodedHeight,
    limit,
    suggestedWidth: widerCaptureWidth(width, encodedHeight, limit),
  };
}

function widerCaptureWidth(width: number, encodedHeight: number, limit: number): number | null {
  const needed = (width * encodedHeight * 1.1) / limit;
  return CAPTURE_WIDTHS.find((value) => value > width && value >= needed) ?? null;
}

export interface ShareSettings {
  instanceUrl: string;
  expire: ShareExpire;
  burnAfterReading: boolean;
  consentedAt: string;
  instanceExpires: ShareExpireCache | null;
}

export interface ShareLinkRequest {
  markdown: string;
  expire: ShareExpire;
  burnAfterReading: boolean;
}

export const SHARE_CONSENT_KEYS = [
  'share.consent.thirdParty',
  'share.consent.encrypted',
  'share.consent.anyoneWithLink',
  'share.consent.expires',
  'share.consent.browserCeiling',
] as const;
export type ShareConsentKey = (typeof SHARE_CONSENT_KEYS)[number];

export type ShareErrorCode =
  | 'unreachable'
  | 'rejected'
  | 'blocked'
  | 'empty'
  | 'noConsent'
  | 'unknown';

export interface ShareLinkResult {
  ok: boolean;
  url?: string;
  deleteUrl?: string;
  error?: ShareErrorCode;
  detail?: string;
}

export interface CaptureSettings {
  palette: string;
  backgroundStyle: string;
  direction: string;
  showPrompt: boolean;
  showProvider: boolean;
  showTimestamp: boolean;
  showTokens: boolean;
  format: CaptureFormat;
  cardLayout: CardLayout;
  range: CaptureRange;
  width: number;
  margin: number;
  cardOpacity: number;
  pixelRatio: number;
  zip: boolean;
}

export type QuickExportFormat = CaptureFormat | 'text';

export interface QuickExportSettings {
  hotkey: string;
  format: QuickExportFormat;
  zip: boolean;
}

export interface PanelHeight {
  panel: number;
  total: number;
}

export interface ExportPromptPayload {
  defaultName: string;
  notice?: string;
  format: QuickExportFormat;
  zip: boolean;
  width: number;
  margin: number;
  cardOpacity: number;
  palette: string;
  backgroundStyle: CaptureBackgroundStyle;
  direction: string;
  pixelRatio: number;
  theme: Theme;
  preview: ExportPromptPreview | null;
  strings: {
    title: string;
    fileName: string;
    zip: string;
    size: string;
    copy: string;
    save: string;
    cancel: string;
    theme: string;
    margin: string;
    cardOpacity: string;
    aiName: string;
    aiNameMenu: string;
    tooTall: CaptureTooTallTemplates;
    share: ExportPromptShareStrings;
  };
  sizes: Array<{ value: number; label: string }>;
  backgroundStyles: Array<{ value: CaptureBackgroundStyle; label: string }>;
  naming: ExportNaming | null;
  share: ExportPromptShareState;
}

export interface ExportPromptPreview {
  payload: MarkdownCapturePayload;
  markdownLabels?: MarkdownLabels;
  readingFont?: 'default' | 'serif';
}

export interface CaptureTooTallTemplates {
  over: string;
  switch: string;
  widen: string;
}

export function captureTooTallNotice(
  verdict: CaptureHeightVerdict,
  format: CaptureFormat,
  templates: CaptureTooTallTemplates,
): string {
  const over = fillTemplate(templates.over, {
    format: format.toUpperCase(),
    limit: String(verdict.limit),
    height: String(verdict.encodedHeight),
  });
  const hint = verdict.suggestedWidth === null
    ? templates.switch
    : fillTemplate(templates.widen, { width: String(verdict.suggestedWidth) });
  return over + (/[。！？]$/.test(over) ? '' : ' ') + hint;
}

export interface ExportNameModel {
  url: string;
  label: string;
  byokType?: ByokProviderType;
}

export interface ExportNaming {
  sections: Array<{ label: string | null; models: ExportNameModel[] }>;
  modelUrl: string;
}

export interface ExportNameRequest {
  id: number;
  providerUrl: string;
}

export type ExportNameResult = { id: number; name: string } | { id: number; error: string };

export interface ExportPromptShareStrings {
  format: string;
  instance: string;
  expire: string;
  burn: string;
  create: string;
  creating: string;
  consentIntro: string;
  consentAccept: string;
}

export interface ExportPromptShareState {
  consented: boolean;
  instanceHost: string;
  expire: ShareExpire;
  burnAfterReading: boolean;
  expires: Array<{ value: ShareExpire; label: string }>;
  consentPoints: Array<{ key: ShareConsentKey; text: string }>;
}

export interface ShareResultState {
  url: string;
  revoked: boolean;
  burned: boolean;
  error: string;
  strings: {
    hint: string;
    copied: string;
    open: string;
    burnBlocked: string;
    revoke: string;
    revoked: string;
    done: string;
  };
}

export type ShareResultAction = 'revoke' | 'open' | 'done';

export type CaptureExportAction = 'copy' | 'save';

export interface CaptureExportChoice {
  kind: 'capture';
  fileName: string;
  format: CaptureFormat;
  zip: boolean;
  width: number;
  margin: number;
  cardOpacity: number;
  palette: string;
  backgroundStyle: CaptureBackgroundStyle;
  action: CaptureExportAction;
}

export interface ShareExportChoice {
  kind: 'share';
  expire: ShareExpire;
  burnAfterReading: boolean;
  consentAccepted: boolean;
}

export type ExportPromptChoice = CaptureExportChoice | ShareExportChoice;

export function captureRidesAsImage(format: string, zip: boolean): boolean {
  return !zip && format === 'png';
}

const CAPTURE_FORMATS: readonly CaptureFormat[] = ['png', 'webp', 'pdf'];

export interface ExportChoiceFallback {
  format: QuickExportFormat;
  zip: boolean;
  width: number;
  margin: number;
  cardOpacity: number;
  palette: string;
  backgroundStyle: CaptureBackgroundStyle;
  expire: ShareExpire;
  burnAfterReading: boolean;
}

export function normalizeExportChoice(
  raw: unknown,
  fallback: ExportChoiceFallback,
): ExportPromptChoice | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<CaptureExportChoice> & Partial<ShareExportChoice>;

  if (value.kind === 'share') {
    return {
      kind: 'share',
      expire: SHARE_EXPIRE_VALUES.includes(value.expire as ShareExpire)
        ? (value.expire as ShareExpire)
        : fallback.expire,
      burnAfterReading: typeof value.burnAfterReading === 'boolean'
        ? value.burnAfterReading
        : fallback.burnAfterReading,
      consentAccepted: value.consentAccepted === true,
    };
  }

  return {
    kind: 'capture',
    fileName: typeof value.fileName === 'string' ? value.fileName.trim() : '',
    format: CAPTURE_FORMATS.includes(value.format as CaptureFormat)
      ? (value.format as CaptureFormat)
      : captureFormatOf(fallback.format),
    zip: typeof value.zip === 'boolean' ? value.zip : fallback.zip,
    width: (CAPTURE_WIDTHS as readonly number[]).includes(value.width as number)
      ? (value.width as number)
      : snapCaptureWidth(fallback.width),
    margin: typeof value.margin === 'number'
      ? clampCaptureMargin(value.margin)
      : clampCaptureMargin(fallback.margin),
    cardOpacity: clampCardOpacity(typeof value.cardOpacity === 'number' ? value.cardOpacity : fallback.cardOpacity),
    palette: CAPTURE_PALETTES.some((entry) => entry.key === value.palette)
      ? (value.palette as string)
      : fallback.palette,
    backgroundStyle: captureBackgroundStyleOf(value.backgroundStyle) ?? fallback.backgroundStyle,
    action: value.action === 'save' ? 'save' : 'copy',
  };
}

export function captureFormatOf(format: QuickExportFormat): CaptureFormat {
  return format === 'text' ? 'png' : format;
}

export interface CaptureTurn {
  prompt: string;
  response: string;
  provider?: string;
  timestamp?: string;
  tokens?: string;
  charts?: CaptureChart[];
}

export interface MarkdownCapturePayload {
  title: string;
  prompt: string;
  content: string;
  summary: string;
  provider: string;
  timestamp: string;
  turns?: CaptureTurn[];
  tokensTotal?: string;
}

export interface MarkdownCaptureOptions {
  imageCompression?: string;
  mode: CaptureMode;
  format: CaptureFormat;
  fileName?: string;
  showPrompt: boolean;
  showContent: boolean;
  showProvider: boolean;
  showTimestamp: boolean;
  showTokens: boolean;
  width: number;
  margin?: number;
  cardOpacity?: number;
  background: string;
  cardTheme: CardTheme;
  cardLayout: CardLayout;
  pixelRatio: number;
  zip: boolean;
}

export interface MarkdownCaptureRequest {
  payload: MarkdownCapturePayload;
  options: MarkdownCaptureOptions;
  markdownLabels?: MarkdownLabels;
  readingFont?: 'default' | 'serif';
  pictures?: Record<string, string>;
}

export interface MarkdownCaptureResult {
  ok: boolean;
  filePath?: string;
  error?: string;
  canceled?: boolean;
}

export type MarkdownExportResult = MarkdownCaptureResult;

export type BatchCaptureFormat = 'pdf' | 'png';

export interface BatchCaptureItem {
  name: string;
  fileStem: string;
  request: MarkdownCaptureRequest;
}

export interface BatchCaptureProgress {
  done: number;
  total: number;
  failed: number;
}

export interface BatchCaptureFailure {
  name: string;
  reason: 'tooTall' | 'error';
  detail?: string;
}

export interface BatchCaptureResult {
  status: 'done' | 'stopped' | 'canceled' | 'busy';
  folder?: string;
  saved: number;
  failed: BatchCaptureFailure[];
}

export interface ZipExportResult {
  ok: boolean;
  canceled?: boolean;
  filePath?: string;
  count?: number;
  error?: string;
}
