import { findBuiltinConnector, readsAnyPage } from './builtinConnectors';
import { instructionLines, intentView, negatorBefore, stripMaterial } from './intentText';
import { findCatalogEntry } from './mcpCatalog';
import { escapeRegExp } from './regex';

/**
 * What the composer needs to know about one connector to decide whether a sentence named it.
 * `connected` is part of the decision, not a filter applied afterwards: matching escalates an
 * ordinary chat turn into an agent run, and a run aimed at a server it cannot reach spends the
 * whole turn arriving at "connect this first". An open connector that the send itself would
 * connect counts as connected (`reachableOnSend`).
 */
export interface KeywordCandidate {
  id: string;
  name: string;
  url: string;
  connected: boolean;
  /** A knowledge base (`kb:<id>`), offered in its own list; its aliases match like its name. */
  knowledge?: boolean;
  aliases?: readonly string[];
}

/** A one-character name would answer for half the alphabet, so it never becomes a keyword. */
const MIN_KEYWORD_LENGTH = 2;

const ASCII_ONLY = /^[\x20-\x7E]+$/;

/**
 * Drop the regions of the message that are material rather than intent. Pasted code and a
 * quoted line are things the user wants looked at; letting either reach for a server is the
 * same mistake the prompt fencing rules exist to prevent, one surface earlier. Kept as a name
 * for the detectors that import it; the rule itself is `stripMaterial`, shared with the memory gate.
 */
export function stripUnreadableRegions(text: string): string {
  return stripMaterial(text);
}

const ALNUM_EDGE = /[a-z0-9]/i;

/**
 * Extensions that make a word a file name (calendar.js, notion.md). Domains stay out of it:
 * notion.so and line.me name the brand.
 */
const FILE_EXTENSION = 'js|jsx|mjs|cjs|ts|tsx|py|rb|go|rs|java|kt|swift|cpp|cs|php|json|ya?ml|toml|xml|html?|css|scss|md|txt|csv|log|sh|ps1|bat|exe|dll|zip|rar|7z|tar|gz|pdf|png|jpe?g|gif|svg|webp|mp4|mp3|sql|db|ini|cfg|conf';

/**
 * An ASCII keyword is fenced by word characters so `line` cannot answer for `deadline`,
 * `online` or `linear`. An underscore, a hyphen joined to a letter and a file extension count as
 * part of the word (my_notion_export.zip, notion-like, calendar.js); a hyphen before digits does
 * not, so "JIRA-123" still names Jira. A CJK name has no word boundaries to anchor to, so it is
 * matched as written. A mixed Latin/CJK keyword is fenced only on its Latin end, so `X` followed
 * by a CJK suffix cannot match inside `max` followed by the same suffix.
 */
function keywordPattern(keyword: string): RegExp {
  const escaped = escapeRegExp(keyword);
  if (!ASCII_ONLY.test(keyword) && !ALNUM_EDGE.test(keyword[0]) && !ALNUM_EDGE.test(keyword[keyword.length - 1])) {
    return new RegExp(escaped, 'gi');
  }
  const before = ALNUM_EDGE.test(keyword[0]) ? '(?<![a-z0-9_])(?<![a-z]-)' : '';
  const after = ALNUM_EDGE.test(keyword[keyword.length - 1]) ? `(?![a-z0-9_])(?!-[a-z])(?!\\.(?:${FILE_EXTENSION})(?![a-z0-9]))` : '';
  return new RegExp(`${before}${escaped}${after}`, 'gi');
}

/**
 * A negator whose verb is not about leaving the connector out: "don't want to miss LINE messages"
 * and "don't let me miss PTT" want it read, "I don't want to open my calendar myself" wants Yobi to
 * open it, "I don't know what's on my calendar" asks.
 */
const NOT_A_REFUSAL = /漏|錯過|错过|錯失|错失|自己|親自|亲自|手動|手动|知道|曉得|晓得|(?<![a-z])(?:know|miss|myself|manually|ourselves)(?![a-z])/i;
/** "I never check…", "we don't use… much": the speaker describing a habit, not an order to the model. */
const SPEAKER_BEFORE = /(?<![a-z])(?:i|we|they|he|she|i['’]d|we['’]d)\s+(?:really\s+|usually\s+|just\s+|honestly\s+)?$/i;

/** Whether the mention at `index` sits in a clause that says not to use it ("don't use notion"). */
function refused(haystack: string, index: number): boolean {
  const negator = negatorBefore(haystack, index);
  if (!negator) return false;
  if (NOT_A_REFUSAL.test(haystack.slice(negator.end, index))) return false;
  return !SPEAKER_BEFORE.test(haystack.slice(Math.max(0, negator.start - 16), negator.start));
}

/** Whether `keyword` occurs in `haystack` other than in a clause that says not to use it. */
function mentions(haystack: string, keyword: string): boolean {
  for (const match of haystack.matchAll(keywordPattern(keyword))) {
    if (!refused(haystack, match.index ?? 0)) return true;
  }
  return false;
}

/** The message with this connector's false friends blanked out, offsets unchanged. */
function withoutFalseFriends(haystack: string, patterns: readonly RegExp[] | undefined): string {
  return (patterns ?? []).reduce((text, pattern) => text.replace(pattern, (hit) => ' '.repeat(hit.length)), haystack);
}

function foldKeyword(word: string): string {
  return word.normalize('NFKC').trim().toLowerCase();
}

/**
 * The display name plus, for a catalog connector, the brand's own name and its sub-services.
 * Reading the catalog name keeps the match alive after the user renames the connector (say, to
 * "Work notes"), the same reason the slash command resolves through the catalog id. A built-in
 * connector has no catalog entry, so its extra names come from the built-in table instead.
 */
function keywordsFor(candidate: KeywordCandidate): string[] {
  const entry = findCatalogEntry(candidate.url);
  const words = [
    candidate.name,
    ...(candidate.aliases ?? []),
    ...(entry ? [entry.name, ...(entry.keywords ?? [])] : []),
    ...(findBuiltinConnector(candidate.id)?.keywords ?? []),
  ];
  const seen = new Set<string>();
  for (const word of words) {
    const folded = foldKeyword(word);
    if (folded.length >= MIN_KEYWORD_LENGTH) seen.add(folded);
  }
  return [...seen];
}

/** Whether the message names this one connector. `haystack` is normalized and stripped. */
function names(haystack: string, candidate: KeywordCandidate): boolean {
  const builtin = findBuiltinConnector(candidate.id);
  const own = withoutFalseFriends(haystack, builtin?.falseFriends);
  if (keywordsFor(candidate).some((keyword) => mentions(own, keyword))) return true;
  const qualified = builtin?.qualified;
  if (qualified && mentions(own, foldKeyword(qualified.name)) && qualified.keywords.some((keyword) => mentions(own, foldKeyword(keyword)))) {
    return true;
  }
  return builtin?.mentionedIn?.(own) === true;
}

/**
 * Which of the offered connectors this message names. Ids come back in the order the candidates
 * were offered, each at most once however many times the message mentions it. The message is
 * read the way every intent detector reads it (`intentView`: full-width folded, material
 * stripped), and a mention in a clause that says not to use it ("don't use notion") does not count.
 */
export function matchConnectorKeywords(
  text: string,
  candidates: readonly KeywordCandidate[],
): string[] {
  // A long paste is read only at its ends, where the instruction sits: "he took the high-speed rail
  // home" in the middle of an article to summarize names no connector.
  const haystack = instructionLines(intentView(text).stripped);
  if (!haystack) return [];
  return candidates.filter((candidate) => candidate.connected && names(haystack, candidate)).map(({ id }) => id);
}

export interface ComposerConnectors {
  /** Every connector the message names. */
  named: string[];
  /** Newly named: they join the conversation, whose later turns then run as an agent. */
  attached: string[];
  /** For this message alone: any link with words around it names one, and most chats hold links. */
  forThisMessage: string[];
}

/** What a typed message does to the composer's connectors. `webOff`: the user switched web off here. */
export function composerConnectors(
  text: string,
  connectors: readonly KeywordCandidate[],
  active: readonly string[],
  webOff: boolean,
): ComposerConnectors {
  const named = matchConnectorKeywords(text, webOff ? connectors.filter(({ id }) => !readsAnyPage(id)) : connectors);
  return {
    named,
    attached: named.filter((id) => !active.includes(id) && !readsAnyPage(id)),
    forThisMessage: named.filter(readsAnyPage),
  };
}
