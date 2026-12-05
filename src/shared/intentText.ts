export function normalizeIntentText(text: string): string {
  return collapseSpaces((text ?? '').normalize('NFKC').replace(/[​-‍⁠﻿]/g, ''));
}

function collapseSpaces(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .trim();
}

export function stripMaterial(text: string): string {
  return (text ?? '')
    .replace(/(```|~~~)[\s\S]*?(?:\1|$)/g, ' ')
    .replace(/``[^\n]+?``/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/^[^\S\n]*>.*$/gm, ' ');
}

const QUOTED = /([「『“"‘《〈])([^」』”"’》〉\n]*)([」』”"’》〉])/g;
const SINGLE_QUOTED = /(?<![\p{L}\p{N}])(')((?:[^'\n]|(?<=\p{L})'(?=\p{L}))*)(')(?![\p{L}\p{N}])/gu;
const QUOTED_FILLER = '＿';

export function maskQuoted(text: string): string {
  const mask = (_all: string, open: string, inner: string, close: string): string => `${open}${QUOTED_FILLER.repeat(inner.length)}${close}`;
  return (text ?? '').replace(QUOTED, mask).replace(SINGLE_QUOTED, mask);
}

export interface IntentView {
  text: string;
  normalized: string;
  stripped: string;
}

export function intentView(text: string): IntentView {
  const normalized = normalizeIntentText(text);
  return { text: text ?? '', normalized, stripped: collapseSpaces(stripMaterial(normalized)) };
}

const NEGATION_WINDOW = 24;
const LOOKBEHIND_CONTEXT = 8;

const CLAUSE_BREAK = /[，,。.！!？?；;：:、\n]|所以|然後|然后|但是?|可是|而是|(?<![為为除])了(?![解結结])(?=[㐀-鿿])|(?<![a-z])(?:and|but|so|then|instead|just)(?![a-z])/gi;

const NEW_REQUEST = /幫我|帮我|幫忙|帮忙|麻煩|麻烦|請你|请你|直接|改用|改成|改為|改为/g;
const LEAD_IN = /自作主張|自作主张|擅作主張|擅作主张|動不動就|动不动就|(?:沒|没|未)有?(?:經過|经过|經|经)?(?:我|你)?的?(?:同意|允許|允许|許可|许可)就?|(?:沒|没)問過?我就?|(?:没)问过?我就?|自己|特地|特意|刻意|偷偷|再|又|還|还|都|也|先|就|一直|隨便|随便|擅自|自動|自动|主動|主动|每次|總是|总是|老是|亂|乱|一定|馬上|马上|立刻|讓它|让它|叫它|它|你|您|妳|們|们|讓|让|叫|要|想|去|來|来|給|给|替|[\s，,]/g;

const CHATTER = '廢話|废话|囉|啰|嚕|噜|客氣|客气';
const ZH_NEGATOR = new RegExp([
  `(?<![要用需想必得何嘛啥])不(?:需要|想要|要|用|必|需|想)(?![忘不緊紧謝谢的只]|要的|${CHATTER})`,
  '(?:無需|无需|無須|无须|毋須|毋须|毋需|沒必要|没必要)',
  '勿(?![忘])',
  `(?<=^|[\\s，,。.！!？?；;：:、「『"“'（(請请託托萬万你您妳們们就也可先還还都又說说])[別别](?![人的處处家名致緻號号墅針针忘樣样只]|${CHATTER})`,
].join('|'), 'g');

const BARE_EN_NEGATOR = /^(?:please\s+)?(?:do\s+not|don['’]?t|never)$/i;
const BARE_ZH_NEGATOR = /^(?:不要|不用|不想|別|别)$/;
const ASIDE = /^(?:please|ever|really|seriously|under\s+any\s+circumstances?|whatever\s+you\s+do|i\s+mean|拜託|拜托|千萬|千万|真的|絕對|绝对)$/i;

const EN_NEGATOR = /(?<![a-z])(?:(?<!why\s+)(?:don['’]?t|do\s+not)|never|no\s+need\s+(?:to|for)|without|rather\s+not)(?![a-z])(?!\s+(?:forget|hesitate|mind|stop)(?![a-z]))/gi;
const EN_NO_ADJACENT = /(?<![a-z])no\s+$/i;
const ZH_MIAN_ADJACENT = /(?<![避以難难不未])免\s*$/;

export function negatedBefore(text: string, index: number, opts?: { window?: number }): boolean {
  return negatorBefore(text, index, opts) !== null;
}

export interface NegatorSpan {
  start: number;
  end: number;
}

function reopened(source: string, negatorEnd: number, end: number): boolean {
  for (const match of source.slice(negatorEnd, end).matchAll(NEW_REQUEST)) {
    const gap = source.slice(negatorEnd, negatorEnd + (match.index ?? 0));
    if (gap.replace(LEAD_IN, '').length > 0) return true;
  }
  return false;
}

export function negatorBefore(text: string, index: number, opts?: { window?: number }): NegatorSpan | null {
  const source = text ?? '';
  const end = Math.max(0, Math.min(index, source.length));
  const windowStart = Math.max(0, end - (opts?.window ?? NEGATION_WINDOW));
  const scanStart = Math.max(0, end - 2 * (opts?.window ?? NEGATION_WINDOW));
  let from = windowStart;
  let segmentStart = scanStart;
  let heldFrom: number | null = null;
  for (const match of source.slice(scanStart, end + 1).matchAll(CLAUSE_BREAK)) {
    const breakStart = scanStart + (match.index ?? 0);
    const breakEnd = breakStart + match[0].length;
    if (breakEnd > end) break;
    const segment = source.slice(segmentStart, breakStart).trim();
    if (heldFrom === null && (BARE_EN_NEGATOR.test(segment) || (match[0] === '.' && BARE_ZH_NEGATOR.test(segment)))) {
      heldFrom = segmentStart + (source.slice(segmentStart, breakStart).length - source.slice(segmentStart, breakStart).trimStart().length);
    } else if (heldFrom !== null && !(segment === '' || ASIDE.test(segment))) {
      heldFrom = null;
    }
    from = Math.max(windowStart, breakEnd);
    segmentStart = breakEnd;
  }
  if (heldFrom !== null) from = heldFrom;
  const contextStart = Math.max(0, from - LOOKBEHIND_CONTEXT);
  const before = source.slice(contextStart, end);
  const spans: NegatorSpan[] = [];
  for (const pattern of [ZH_NEGATOR, EN_NEGATOR]) {
    for (const match of before.matchAll(pattern)) {
      const start = contextStart + (match.index ?? 0);
      if (start >= from) spans.push({ start, end: start + match[0].length });
    }
  }
  const clause = source.slice(from, end);
  for (const adjacent of [EN_NO_ADJACENT, ZH_MIAN_ADJACENT]) {
    const match = adjacent.exec(clause);
    if (match) spans.push({ start: from + match.index, end: from + match.index + match[0].length });
  }
  const live = spans.filter((span) => !reopened(source, span.end, end));
  return live.reduce<NegatorSpan | null>((last, span) => (!last || span.start > last.start ? span : last), null);
}

const WHO_FOR = /幫我|帮我|幫忙|帮忙|替我|給我|给我/g;

export function negatedRightBefore(text: string, index: number): boolean {
  const negator = negatorBefore(text, index);
  if (!negator) return false;
  return (text ?? '').slice(negator.end, index).replace(WHO_FOR, '').replace(LEAD_IN, '').length === 0;
}

export const MAX_INTENT_CHARS = 600;
const MAX_INSTRUCTION_LINE_CHARS = 200;

const COLON_END = /[：:]\s*$/;
const SENTENCE_STOP = /[。！!？?]|\.(?=\s|$)/g;

function leadingInstruction(line: string): string {
  const colon = line.search(/(?<!\d)[：:]|[：:](?!\d)/);
  if (colon <= 0 || colon >= MAX_INSTRUCTION_LINE_CHARS) return '';
  const opening = line.slice(0, colon + 1);
  return opening.search(SENTENCE_STOP) < 0 ? opening.trim() : '';
}

function trailingInstruction(line: string): string {
  let after = 0;
  for (const match of line.matchAll(SENTENCE_STOP)) after = (match.index ?? 0) + match[0].length;
  const tail = line.slice(after).trim();
  return after > 0 && tail.length <= MAX_INSTRUCTION_LINE_CHARS ? tail : '';
}

const MIN_PARAGRAPH_CHARS = 40;

function typedUnderParagraph(lines: readonly string[]): boolean {
  if (lines.length < 2) return false;
  const last = lines[lines.length - 1];
  const above = lines[lines.length - 2];
  if (last.length > MAX_INSTRUCTION_LINE_CHARS) return false;
  return above.length >= MIN_PARAGRAPH_CHARS && above.length >= last.length * 2;
}

export function instructionLines(text: string, maxChars: number = MAX_INTENT_CHARS): string {
  const source = text ?? '';
  if (source.length <= maxChars) return source;
  const lines = source.split('\n').map((line) => line.trim()).filter(Boolean);
  if (lines.length === 0) return '';
  const first = lines[0];
  const last = lines[lines.length - 1];
  const short = (line: string): boolean => line.length <= MAX_INSTRUCTION_LINE_CHARS;
  const head = short(first) ? first : leadingInstruction(first);
  const tail = lines.length === 1 ? trailingInstruction(first) : short(last) ? last : trailingInstruction(last);
  const ends = [typedUnderParagraph(lines) && !COLON_END.test(head) ? '' : head, tail];
  return ends.filter(Boolean).join('\n');
}

const MAX_HEAD_CHARS = 40;
const HEAD_END = /(?<!\d)[：:]|[：:](?!\d)|\n/;

export function splitInstructionHead(text: string): { head: string; rest: string; byColon: boolean } | null {
  const source = text ?? '';
  const end = source.search(HEAD_END);
  if (end <= 0 || end > MAX_HEAD_CHARS) return null;
  const head = source.slice(0, end).trim();
  return head ? { head, rest: source.slice(end + 1), byColon: source[end] !== '\n' } : null;
}
