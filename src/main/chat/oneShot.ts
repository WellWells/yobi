import { isByokTargetUrl } from '../../shared/types';
import { measureFor, promptCapFor } from './conversationContext';

const PARAGRAPH_MARK = '¶';
export const PARAGRAPH_RULE = `- A line holding only ${PARAGRAPH_MARK} marks a break between paragraphs: keep one on its own line wherever a paragraph break belongs in your reply.`;
const BLANK_RUN = /\n[ \t]*\n(?:[ \t]*\n)*/g;

export function markParagraphs(value: string, mark: boolean): string {
  return mark ? value.trim().replace(BLANK_RUN, `\n${PARAGRAPH_MARK}\n`) : value.trim();
}

export function restoreParagraphs(text: string): string {
  return text
    .split('\n')
    .map((line) => (line.trim() === PARAGRAPH_MARK ? '' : line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n');
}

const WRAPPING_FENCE = /^(`{3,}|~{3,})[ \t]*(?:markdown|md|text)?[ \t]*\n([\s\S]*?)\n\1[ \t]*$/i;
const QUOTE_PAIRS: ReadonlyArray<[string, string]> = [['"', '"'], ['“', '”'], ['「', '」'], ['『', '』']];

export function cleanOneShotReply(raw: string, original = ''): string {
  let text = raw.trim();
  const source = original.trim();
  const fenced = WRAPPING_FENCE.exec(text);
  if (fenced && !WRAPPING_FENCE.test(source)) text = fenced[2].trim();
  for (const [open, close] of QUOTE_PAIRS) {
    if (text.length < 2 || !text.startsWith(open) || !text.endsWith(close)) continue;
    const inner = text.slice(open.length, text.length - close.length);
    const sourceQuoted = source.startsWith(open) && source.endsWith(close);
    if (!sourceQuoted && !inner.includes(open) && !inner.includes(close)) text = inner.trim();
    break;
  }
  return text;
}

export function fitsProvider(providerUrl: string, prompt: string, byokBudgetChars: number): boolean {
  const cap = isByokTargetUrl(providerUrl) ? byokBudgetChars : promptCapFor(providerUrl);
  return cap <= 0 || measureFor(providerUrl)(prompt) <= cap;
}

export type OneShotPhase = 'waiting' | 'running';

export interface OneShotIo {
  byokBudgetChars: number;
  signal: AbortSignal;
  onProgress: (phase: OneShotPhase) => void;
  laneBusy: () => boolean;
  runBrowser: (providerUrl: string, prompt: string, onStart: () => void) => Promise<string>;
  runByok: (providerUrl: string, prompt: string) => Promise<string>;
  describeError: (err: unknown) => string;
}

export type OneShotReply =
  | { ok: true; reply: string }
  | { ok: false; reason: 'cancelled' }
  | { ok: false; reason: 'failed'; error: string };

export async function runOneShot(providerUrl: string, prompt: string, io: OneShotIo): Promise<OneShotReply> {
  try {
    let reply: string;
    if (!isByokTargetUrl(providerUrl)) {
      if (io.laneBusy()) io.onProgress('waiting');
      reply = await io.runBrowser(providerUrl, prompt, () => io.onProgress('running'));
    } else {
      io.onProgress('running');
      reply = await io.runByok(providerUrl, prompt);
    }
    if (io.signal.aborted) return { ok: false, reason: 'cancelled' };
    return { ok: true, reply };
  } catch (err: unknown) {
    if (io.signal.aborted) return { ok: false, reason: 'cancelled' };
    return { ok: false, reason: 'failed', error: io.describeError(err) };
  }
}
