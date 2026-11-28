/*
 * The one pre-processing every user-text intent detector shares (web, research, flow, image,
 * connector keywords, the memory gate), so they all strip the same material and fold full-width
 * letters alike.
 *
 * Everything here is structure and characters: no detector-specific wording, and no `\b` next
 * to CJK (an ASCII word boundary never exists between two CJK characters).
 */

/**
 * Full-width ASCII folded to ASCII (letters, slashes, question marks; the ideographic space → a
 * space), zero-width characters dropped, and runs of spaces collapsed. Line breaks stay: detectors
 * read the first line as an instruction head and `>` at a line start as a quote. CJK text is left
 * as written — NFKC only touches compatibility forms (half-width katakana, circled digits), and
 * CJK corner brackets and punctuation are not among them.
 */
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

/**
 * Drop the regions of a message that are material rather than intent: fenced blocks (``` or
 * ~~~, an unclosed one running to the end, i.e. a block still being pasted), inline code spans
 * (`x` and ``x``) and `>` quote lines. Each region becomes a space, so the words on either side
 * never join into a new one. Corner-bracket quotes stay: a connector named inside them is named.
 */
export function stripMaterial(text: string): string {
  return (text ?? '')
    .replace(/(```|~~~)[\s\S]*?(?:\1|$)/g, ' ')
    .replace(/``[^\n]+?``/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/^[^\S\n]*>.*$/gm, ' ');
}

const QUOTED = /([「『“"‘《〈])([^」』”"’》〉\n]*)([」』”"’》〉])/g;
/**
 * An ASCII single quote opens only where a word does not end and closes only where one does not
 * start, so the apostrophes of I'm and don't stay inside the quote or outside it as written.
 */
const SINGLE_QUOTED = /(?<![\p{L}\p{N}])(')((?:[^'\n]|(?<=\p{L})'(?=\p{L}))*)(')(?![\p{L}\p{N}])/gu;
/** Stands in for each quoted character: NFKC has folded every full-width form, so none is left to clash. */
const QUOTED_FILLER = '＿';

/**
 * The quotes kept, what they hold blanked out at the same length, so match indexes still line up.
 * For a detector whose hit inside quotes reports someone's words rather than asks; the connector
 * keywords do not use it, since a connector name in quotes really names it. Single quotes (curly
 * and ASCII) and title brackets count too.
 */
export function maskQuoted(text: string): string {
  const mask = (_all: string, open: string, inner: string, close: string): string => `${open}${QUOTED_FILLER.repeat(inner.length)}${close}`;
  return (text ?? '').replace(QUOTED, mask).replace(SINGLE_QUOTED, mask);
}

export interface IntentView {
  /** As the user sent it. */
  text: string;
  /** `normalizeIntentText(text)`. */
  normalized: string;
  /** The normalized text without material (`stripMaterial`), spaces collapsed again. */
  stripped: string;
}

/** Both forms at once, so a caller running several detectors computes them once. */
export function intentView(text: string): IntentView {
  const normalized = normalizeIntentText(text);
  return { text: text ?? '', normalized, stripped: collapseSpaces(stripMaterial(normalized)) };
}

/** How far back from a hit a negator may sit, in characters. */
const NEGATION_WINDOW = 24;
/** Characters before the clause that a negator's lookbehind may read ("why " before "don't"). */
const LOOKBEHIND_CONTEXT = 8;

/**
 * Where the clause the hit belongs to begins: punctuation, a line break, a word that starts a
 * new instruction ("don't search, just draw", "not text but a drawing"), or a Chinese
 * sentence-final particle that closes a sentence typed without a comma — not where that character
 * is part of a word.
 */
const CLAUSE_BREAK = /[，,。.！!？?；;：:、\n]|所以|然後|然后|但是?|可是|而是|(?<![為为除])了(?![解結结])(?=[㐀-鿿])|(?<![a-z])(?:and|but|so|then|instead|just)(?![a-z])/gi;

/**
 * A new request opening inside a clause the user ran together with no comma ("help me", "just",
 * "switch to"): "no need to explain just draw", "not Gmail switch to Notion". It ends the reach of
 * a negator before it, but only when something the negator refuses stands between the two:
 * "don't help me draw" and "don't help me draw again" still refuse.
 */
const NEW_REQUEST = /幫我|帮我|幫忙|帮忙|麻煩|麻烦|請你|请你|直接|改用|改成|改為|改为/g;
/**
 * Words that only lead into the refused verb, so a gap made of them alone refuses nothing yet —
 * including how the refused act would be done ("on your own", "without asking me first", "every
 * time", "specially").
 */
const LEAD_IN = /自作主張|自作主张|擅作主張|擅作主张|動不動就|动不动就|(?:沒|没|未)有?(?:經過|经过|經|经)?(?:我|你)?的?(?:同意|允許|允许|許可|许可)就?|(?:沒|没)問過?我就?|(?:没)问过?我就?|自己|特地|特意|刻意|偷偷|再|又|還|还|都|也|先|就|一直|隨便|随便|擅自|自動|自动|主動|主动|每次|總是|总是|老是|亂|乱|一定|馬上|马上|立刻|讓它|让它|叫它|它|你|您|妳|們|们|讓|让|叫|要|想|去|來|来|給|给|替|[\s，,]/g;

/*
 * Negators. A Chinese "not" word does not count where it forms an either-or question ("draw or
 * not?"), a "why not", a "must", a reminder ("don't forget to") or a double negative, as an
 * adjective ("unnecessary"), in a set phrase ("no matter", "no thanks"), nor before "only" ("don't
 * only check Gmail" asks for more, not for less). The imperative "don't" counts only opening a
 * clause or after a word that leads into it ("please don't"), never inside a longer word. Phrases
 * that wave off politeness or chatter ("no need to be polite", "cut the chatter") do not refuse
 * the request after them.
 */
const CHATTER = '廢話|废话|囉|啰|嚕|噜|客氣|客气';
const ZH_NEGATOR = new RegExp([
  `(?<![要用需想必得何嘛啥])不(?:需要|想要|要|用|必|需|想)(?![忘不緊紧謝谢的只]|要的|${CHATTER})`,
  '(?:無需|无需|無須|无须|毋須|毋须|毋需|沒必要|没必要)',
  '勿(?![忘])',
  `(?<=^|[\\s，,。.！!？?；;：:、「『"“'（(請请託托萬万你您妳們们就也可先還还都又說说])[別别](?![人的處处家名致緻號号墅針针忘樣样只]|${CHATTER})`,
].join('|'), 'g');

/*
 * A negator standing alone before a comma or an ellipsis still refuses what follows the aside:
 * "Do not, under any circumstances, search the web", "Never, ever search", "Don't... search
 * online". A bare Chinese "don't" before a comma is an answer ("no, search it instead"), so only
 * the ellipsis holds it.
 */
const BARE_EN_NEGATOR = /^(?:please\s+)?(?:do\s+not|don['’]?t|never)$/i;
const BARE_ZH_NEGATOR = /^(?:不要|不用|不想|別|别)$/;
const ASIDE = /^(?:please|ever|really|seriously|under\s+any\s+circumstances?|whatever\s+you\s+do|i\s+mean|拜託|拜托|千萬|千万|真的|絕對|绝对)$/i;

/** "don't forget to …", "never mind", "why don't you …" ask for the thing, not against it. */
const EN_NEGATOR = /(?<![a-z])(?:(?<!why\s+)(?:don['’]?t|do\s+not)|never|no\s+need\s+(?:to|for)|without|rather\s+not)(?![a-z])(?!\s+(?:forget|hesitate|mind|stop)(?![a-z]))/gi;
/** A bare "no" counts only right before the hit: "no web search", not "no, search it". */
const EN_NO_ADJACENT = /(?<![a-z])no\s+$/i;
/** The Chinese "spare" negator counts only right before the hit: elsewhere it is part of "free" or "avoid". */
const ZH_MIAN_ADJACENT = /(?<![避以難难不未])免\s*$/;

/**
 * Whether the hit at `index` is negated: a negator sits in the same clause, at most `window`
 * characters before it — "don't search online", "no need to search the web". Questions and
 * reminders ("draw or not?", "don't forget to draw", "have no choice but to search") are not
 * negations.
 * Pass the text the hit was found in, normalized (`normalizeIntentText`) so full-width words fold.
 */
export function negatedBefore(text: string, index: number, opts?: { window?: number }): boolean {
  return negatorBefore(text, index, opts) !== null;
}

/** Where a negator sits in `text`: `start` and `end` of the negating word. */
export interface NegatorSpan {
  start: number;
  end: number;
}

/** Whether a new request opens between a negator and the hit, after something it refuses. */
function reopened(source: string, negatorEnd: number, end: number): boolean {
  for (const match of source.slice(negatorEnd, end).matchAll(NEW_REQUEST)) {
    const gap = source.slice(negatorEnd, negatorEnd + (match.index ?? 0));
    if (gap.replace(LEAD_IN, '').length > 0) return true;
  }
  return false;
}

/**
 * The negator that negates the hit at `index` (see `negatedBefore`), the last one when several
 * do; null when none does. A caller that must know what the negator refuses reads the words
 * between its `end` and the hit.
 */
export function negatorBefore(text: string, index: number, opts?: { window?: number }): NegatorSpan | null {
  const source = text ?? '';
  const end = Math.max(0, Math.min(index, source.length));
  const windowStart = Math.max(0, end - (opts?.window ?? NEGATION_WINDOW));
  // A bare negator before asides may sit further back than the window ("Do not, under any
  // circumstances, search"), so the breaks are read from twice as far.
  const scanStart = Math.max(0, end - 2 * (opts?.window ?? NEGATION_WINDOW));
  let from = windowStart;
  let segmentStart = scanStart;
  /** Where a bare negator's clause began, while only asides have followed it. */
  let heldFrom: number | null = null;
  // One character past the hit stays visible, so a break's lookahead (a particle before a CJK verb) can see it.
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
  // A few characters before the clause stay visible to lookbehinds (a negator inside a longer
  // word, "why don't" is not a refusal); a match must still start inside the clause.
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

/** Who the refused act is for, which still sits right before it: "no need to check the weather for me". */
const WHO_FOR = /幫我|帮我|幫忙|帮忙|替我|給我|给我/g;

/**
 * Whether the hit is refused by a negator right before it, with at most lead-in words between
 * ("don't send", "don't save again"): for a cue that a negator describing something else in the
 * same clause must not cancel — "draw a cat not too big send it to me tomorrow morning" still sends.
 */
export function negatedRightBefore(text: string, index: number): boolean {
  const negator = negatorBefore(text, index);
  if (!negator) return false;
  return (text ?? '').slice(negator.end, index).replace(WHO_FOR, '').replace(LEAD_IN, '').length === 0;
}

/** Longer than this, a message is mostly pasted material, not something the user typed. */
export const MAX_INTENT_CHARS = 600;
/** A line this short at either end of a long message is where the instruction to it sits. */
const MAX_INSTRUCTION_LINE_CHARS = 200;

const COLON_END = /[：:]\s*$/;
/** Where a sentence ends: CJK and ASCII stops, an ASCII period only before a space. */
const SENTENCE_STOP = /[。！!？?]|\.(?=\s|$)/g;

/**
 * The instruction typed in front of a paste on the same line: an opening up to its first colon,
 * with no sentence ended before it ("make this a Notion page: <text>"). An article's own first
 * sentence ends at a stop, not a colon, so it is never taken. '' when there is none.
 */
function leadingInstruction(line: string): string {
  const colon = line.search(/(?<!\d)[：:]|[：:](?!\d)/);
  if (colon <= 0 || colon >= MAX_INSTRUCTION_LINE_CHARS) return '';
  const opening = line.slice(0, colon + 1);
  return opening.search(SENTENCE_STOP) < 0 ? opening.trim() : '';
}

/**
 * The instruction typed after a paste on the same line: what follows the last stop, when the line
 * does not end at one ("<article>. Please put the above into a Notion page"). '' when there is none.
 */
function trailingInstruction(line: string): string {
  let after = 0;
  for (const match of line.matchAll(SENTENCE_STOP)) after = (match.index ?? 0) + match[0].length;
  const tail = line.slice(after).trim();
  return after > 0 && tail.length <= MAX_INSTRUCTION_LINE_CHARS ? tail : '';
}

/** A line this long is a paragraph of the paste, not a line someone typed as an instruction. */
const MIN_PARAGRAPH_CHARS = 40;

/**
 * The short last line was typed under the paste: the line above it is a paragraph, at least twice
 * as long. A short line under short lines — a stack frame, a list item, a letter's "John" — is the
 * paste's own end, and the instruction is then the first line.
 */
function typedUnderParagraph(lines: readonly string[]): boolean {
  if (lines.length < 2) return false;
  const last = lines[lines.length - 1];
  const above = lines[lines.length - 2];
  if (last.length > MAX_INSTRUCTION_LINE_CHARS) return false;
  return above.length >= MIN_PARAGRAPH_CHARS && above.length >= last.length * 2;
}

/**
 * The part of a message its intent is read from: all of it when short (`maxChars`), otherwise its
 * ends — "summarize these meeting notes⏎<3,000 characters>" or "<article>⏎what's the yen at now?".
 * Whatever a pasted text says in its middle is material. A short last line typed under a paragraph
 * is the instruction to the paste, so the first line is then the paste's title ("<headline>⏎<body>⏎
 * summarize this") unless it ends at a colon that introduces what follows; a paste that ends in
 * short lines keeps its first line (`typedUnderParagraph`). A long end line still gives up the
 * instruction typed on the same line as the paste, before a colon or after the last stop. Pass the
 * normalized, stripped text.
 */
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

/** How long an opening may run before its colon or line break and still be an instruction head. */
const MAX_HEAD_CHARS = 40;
// A colon between digits (8:00, 16:9) is a time or a ratio, not the end of a head.
const HEAD_END = /(?<!\d)[：:]|[：:](?!\d)|\n/;

/**
 * "Translate: <text>", "Here is an article:⏎<text>": a short opening that ends at a colon or a line
 * break, and what follows it. Each detector decides whether its head alone carries the intent (the
 * rest is then material) — the split itself is structure only. `byColon` tells "Translate: …" from
 * a first line that merely ends ("Good morning⏎help me…"). Null when there is no such opening.
 */
export function splitInstructionHead(text: string): { head: string; rest: string; byColon: boolean } | null {
  const source = text ?? '';
  const end = source.search(HEAD_END);
  if (end <= 0 || end > MAX_HEAD_CHARS) return null;
  const head = source.slice(0, end).trim();
  return head ? { head, rest: source.slice(end + 1), byColon: source[end] !== '\n' } : null;
}
