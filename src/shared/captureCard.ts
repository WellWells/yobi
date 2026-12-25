import { clampCardOpacity } from './types';
import type {
  CaptureExportAction, CaptureFormat, CaptureSettings, CaptureTurn, CardLayout, CardTheme, MarkdownCapturePayload,
  MarkdownCaptureRequest,
} from './types';
import { captureBackgroundCss, paletteCardTheme } from './capturePalettes';
import type { CaptureBackgroundStyle, CaptureDirection } from './capturePalettes';
import { splitLeadingTitle } from './markdownTitle';

export function mustShowPrompt(cardLayout: CardLayout, exportedTurnCount: number): boolean {
  return cardLayout === 'bubble' || exportedTurnCount > 1;
}

export interface CardStyle {
  background: string;
  cardTheme: CardTheme;
  width: number;
  margin: number;
  cardOpacity: number;
  pixelRatio: number;
}

export function cardStyleFromSettings(settings: CaptureSettings, palette = ''): CardStyle {
  const key = palette.trim() || settings.palette;
  return {
    background: captureBackgroundCss(
      key,
      settings.backgroundStyle as CaptureBackgroundStyle,
      settings.direction as CaptureDirection,
    ),
    cardTheme: paletteCardTheme(key),
    width: settings.width,
    margin: settings.margin,
    cardOpacity: clampCardOpacity(settings.cardOpacity),
    pixelRatio: settings.pixelRatio,
  };
}

export interface DocumentCardLook {
  palette: string;
  backgroundStyle: CaptureBackgroundStyle;
  direction: string;
  width: number;
  margin: number;
  cardOpacity: number;
  pixelRatio: number;
}

export function documentCardPayload(markdown: string): MarkdownCapturePayload {
  const { title, body } = splitLeadingTitle(markdown);
  return {
    title,
    prompt: '',
    content: body,
    summary: '',
    provider: '',
    timestamp: '',
    turns: [{ prompt: '', response: body, provider: '', timestamp: '' }],
  };
}

export function documentCardRequest(
  payload: MarkdownCapturePayload,
  look: DocumentCardLook,
  output: { format: CaptureFormat; zip: boolean; action: CaptureExportAction; fileName?: string },
): MarkdownCaptureRequest {
  return {
    payload,
    options: {
      mode: output.action === 'save' ? 'save' : 'copy',
      format: output.format,
      ...(output.fileName === undefined ? {} : { fileName: output.fileName }),
      showPrompt: false,
      showContent: true,
      showProvider: false,
      showTimestamp: false,
      showTokens: false,
      cardLayout: 'document',
      width: look.width,
      margin: look.margin,
      cardOpacity: clampCardOpacity(look.cardOpacity),
      background: captureBackgroundCss(look.palette, look.backgroundStyle, look.direction as CaptureDirection),
      cardTheme: paletteCardTheme(look.palette),
      pixelRatio: look.pixelRatio,
      zip: output.zip,
    },
  };
}

export function cardTurns(payload: MarkdownCapturePayload): CaptureTurn[] {
  if (payload.turns?.length) return payload.turns;
  return [{ prompt: payload.prompt, response: payload.content, provider: payload.provider, timestamp: payload.timestamp }];
}

const CARD_TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hour12: false,
};

function cardTimeFormat(locale: string): Intl.DateTimeFormat {
  try {
    return new Intl.DateTimeFormat(locale, CARD_TIME_OPTIONS);
  } catch {
    return new Intl.DateTimeFormat(undefined, CARD_TIME_OPTIONS);
  }
}

export function formatCardTime(ts: string | number, locale: string): string {
  if (!ts) return '';
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return String(ts);
  return cardTimeFormat(locale).format(date);
}
