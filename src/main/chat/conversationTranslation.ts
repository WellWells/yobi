import { appendTurn, stringifyMarker, withoutMarkerLines } from '../../shared/conversationDoc';
import type { ConversationTurn, TurnLabels, TurnMeta } from '../../shared/conversationDoc';
import { stockChartsOf } from '../../shared/stockChart';
import { weatherChartsOf } from '../../shared/weatherChart';
import { widgetsOf } from '../../shared/widgets/turnWidgets';
import type { TranslateLanguage } from '../../shared/translateLanguages';
import type { OneShotIo } from './oneShot';
import { translateTurnPair } from './translateRun';

export interface TranslatedTurn {
  prompt: string;
  response: string;
  meta: TurnMeta;
}

export type ConversationTurnsResult =
  | { ok: true; turns: TranslatedTurn[]; kept: number }
  | { ok: false; reason: 'cancelled' | 'tooLong' | 'empty' | 'failed'; error?: string; turn?: number };

export function copiedTurnMeta(meta: TurnMeta): TurnMeta {
  const kept: TurnMeta = {};
  if (typeof meta.p === 'string' && meta.p) kept.p = meta.p;
  if (typeof meta.t === 'string' && meta.t) kept.t = meta.t;
  if (Array.isArray(meta.a)) {
    const names = meta.a.filter((name): name is string => typeof name === 'string');
    if (names.length > 0) kept.a = names;
  }
  const charts = stockChartsOf(meta);
  if (charts.length > 0) kept.sc = charts;
  const weather = weatherChartsOf(meta);
  if (weather.length > 0) kept.wc = weather;
  const widgets = widgetsOf(meta);
  if (widgets.length > 0) kept.wg = widgets;
  return kept;
}

export async function translateConversationTurns(
  turns: readonly ConversationTurn[],
  to: TranslateLanguage,
  providerUrl: string,
  io: OneShotIo,
  onTurn: (done: number) => void,
): Promise<ConversationTurnsResult> {
  const out: TranslatedTurn[] = [];
  let kept = 0;
  for (let index = 0; index < turns.length; index++) {
    if (io.signal.aborted) return { ok: false, reason: 'cancelled' };
    onTurn(index);
    if (io.signal.aborted) return { ok: false, reason: 'cancelled' };
    const turn = turns[index];
    if (typeof turn.meta.lyrics === 'string' && turn.meta.lyrics) {
      const { translateLyricsText } = await import('../lyrics/lyricsTranslation');
      try {
        const prompt = await translateLyricsText(turn.prompt, to, io.signal);
        const response = await translateLyricsText(turn.response, to, io.signal);
        const lyrics = await translateLyricsText(turn.meta.lyrics, to, io.signal);
        out.push({ prompt, response, meta: { ...copiedTurnMeta(turn.meta), lyrics } });
      } catch (err) {
        return io.signal.aborted ? { ok: false, reason: 'cancelled' }
          : { ok: false, reason: 'failed', error: (err as Error).message, turn: index + 1 };
      }
      continue;
    }
    const result = await translateTurnPair(turn.prompt, turn.response, to, providerUrl, io);
    if (!result.ok) {
      return result.reason === 'cancelled' ? result : { ...result, turn: index + 1 };
    }
    kept += result.kept;
    out.push({ prompt: result.prompt, response: result.response, meta: copiedTurnMeta(turn.meta) });
  }
  if (io.signal.aborted) return { ok: false, reason: 'cancelled' };
  return { ok: true, turns: out, kept };
}

export interface TranslatedConversationLabels extends TurnLabels {
  provider: string;
  time: string;
}

export function assembleTranslatedConversation(args: {
  title: string;
  provider: string | null;
  time: string;
  labels: TranslatedConversationLabels;
  turns: readonly TranslatedTurn[];
}): string {
  const head = [
    `# ${args.title}`,
    '',
    `<!-- yobi:thread ${stringifyMarker({ v: 1 })} -->`,
    '',
    ...(args.provider?.trim() ? [`## ${args.labels.provider}`, '', args.provider.trim(), ''] : []),
    `## ${args.labels.time}`,
    '',
    args.time,
  ].join('\n');
  return args.turns.reduce((raw, turn) => appendTurn(raw, {
    ...turn,
    prompt: withoutMarkerLines(turn.prompt),
    response: withoutMarkerLines(turn.response),
  }, args.labels), head);
}
