import { isFailedTurn, stripConversationMarkers } from '../../../shared/conversationDoc';
import type { ConversationDoc, ConversationTurn } from '../../../shared/conversationDoc';
import { formatCardTime } from '../../../shared/captureCard';
import { resolveCardTitle } from '../../../shared/markdownTitle';
import { notionDocParts } from '../../../shared/notion/notionDoc';
import { notionToDisplay, plainNotionTitle } from '../../../shared/notion/notionDisplay';
import type {
  CaptureFormat,
  CaptureRange,
  CaptureSettings,
  CaptureTurn,
  MarkdownCaptureRequest,
} from '../../../shared/types';
import { DEFAULT_CAPTURE_WIDTH, clampCaptureMargin, clampCardOpacity } from '../../../shared/types';
import type { MarkdownBlocks } from '../utils/parseMarkdownBlocks';
import { totalTokenLabel, turnTokenLabel } from '../utils/captureTokens';
import { captureBackgroundCss, paletteCardTheme } from './captureTheme';
import type { CaptureBackgroundStyle, CaptureDirection } from './captureTheme';
import { chartsToCapture, type ChartViews } from '../store/chartStore';
import { buildCaptureRequest } from './captureRequest';
import type { CaptureLook } from './captureRequest';

type Translate = (key: string) => string;

export function captureLookFrom(capture: CaptureSettings): CaptureLook {
  return {
    background: captureBackgroundCss(
      capture.palette,
      capture.backgroundStyle as CaptureBackgroundStyle,
      capture.direction as CaptureDirection,
    ),
    cardTheme: paletteCardTheme(capture.palette),
    cardLayout: capture.cardLayout,
    width: capture.width || DEFAULT_CAPTURE_WIDTH,
    margin: clampCaptureMargin(capture.margin),
    cardOpacity: clampCardOpacity(capture.cardOpacity),
    pixelRatio: capture.pixelRatio === 2 ? 2 : 1,
    zip: capture.zip,
    showProvider: capture.showProvider,
    showTimestamp: capture.showTimestamp,
    showTokens: capture.showTokens,
  };
}

function exportedTurns(conversation: ConversationDoc | null): ConversationTurn[] {
  return (conversation?.turns ?? []).filter((turn) => !isFailedTurn(turn));
}

export function captureTurnsFor(
  conversation: ConversationDoc | null,
  blocks: MarkdownBlocks | null,
  locale: string,
  t: Translate,
  views?: ChartViews,
): CaptureTurn[] {
  const docProvider = blocks?.provider || '';
  const docTime = formatCardTime(blocks?.time || '', locale);
  const turns = exportedTurns(conversation);
  if (turns.length > 0) {
    return turns.map((turn) => ({
      prompt: turn.prompt,
      response: turn.response,
      provider: turn.meta.p || docProvider,
      timestamp: formatCardTime(turn.meta.t ?? '', locale) || docTime,
      tokens: turnTokenLabel(turn.meta, t),
      ...chartsToCapture(turn.meta, views),
    }));
  }
  if (!blocks?.prompt && !blocks?.response) return [];
  return [{
    prompt: blocks.prompt || '',
    response: blocks.response || '',
    provider: docProvider,
    timestamp: docTime,
  }];
}

export function exportDefaultNames(fileName: string, docTitle: string | null): { title: string; fileName: string } {
  const name = docTitle?.trim() || fileName.replace(/\.md$/i, '');
  return { title: name, fileName: name };
}

export interface ConversationCaptureSource {
  content: string;
  blocks: MarkdownBlocks;
  conversation: ConversationDoc | null;
  title: string;
  fileName: string;
}

export interface ConversationCaptureChoice {
  look: CaptureLook;
  format: CaptureFormat;
  range: CaptureRange;
  showPrompt: boolean;
  locale: string;
  t: Translate;
  chartViews?: ChartViews;
}

export function readableCaptureSource(source: ConversationCaptureSource, t: Translate): ConversationCaptureSource {
  const doc = notionDocParts(source.content);
  if (!doc) return source;
  const body = notionToDisplay(doc.body, { unsupported: t('notion.block.unsupported') });
  const at = doc.thread.notion.at;
  return {
    ...source,
    content: body,
    title: source.title === doc.title ? plainNotionTitle(doc.title) : source.title,
    blocks: { ...source.blocks, title: plainNotionTitle(doc.title), prompt: '', response: body, provider: 'Notion', time: at },
    conversation: {
      title: plainNotionTitle(doc.title),
      provider: 'Notion',
      time: null,
      thread: doc.thread,
      turns: [{ prompt: '', response: body, meta: { p: 'Notion', t: at } }],
    },
  };
}

export function conversationCaptureRequest(
  original: ConversationCaptureSource,
  choice: ConversationCaptureChoice,
): MarkdownCaptureRequest {
  const source = readableCaptureSource(original, choice.t);
  const { blocks, conversation } = source;
  const contentToCapture = blocks.response
    ? stripConversationMarkers(blocks.response)
    : resolveCardTitle(source.title, stripConversationMarkers(source.content)).body;
  const turnMetas = exportedTurns(conversation);
  return buildCaptureRequest({
    ...choice.look,
    title: source.title,
    fileName: source.fileName,
    format: choice.format,
    range: choice.range,
    showPrompt: choice.showPrompt,
    prompt: stripConversationMarkers(blocks.prompt || ''),
    content: contentToCapture,
    summary: '',
    provider: blocks.provider || '',
    timestamp: formatCardTime(blocks.time || '', choice.locale),
    turns: captureTurnsFor(conversation, blocks, choice.locale, choice.t, choice.chartViews),
    tokensTotal: totalTokenLabel(choice.range === 'last' ? turnMetas.slice(-1) : turnMetas, choice.t),
  });
}
