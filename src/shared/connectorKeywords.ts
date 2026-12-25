import { findBuiltinConnector, readsAnyPage } from './builtinConnectors';
import { instructionLines, intentView, negatorBefore, stripMaterial } from './intentText';
import { basesByName } from './knowledgeBase';
import { findCatalogEntry } from './mcpCatalog';
import { escapeRegExp } from './regex';

export interface KeywordCandidate {
  id: string;
  name: string;
  url: string;
  connected: boolean;
  knowledge?: boolean;
  aliases?: readonly string[];
}

const MIN_KEYWORD_LENGTH = 2;

const ASCII_ONLY = /^[\x20-\x7E]+$/;

export function stripUnreadableRegions(text: string): string {
  return stripMaterial(text);
}

const ALNUM_EDGE = /[a-z0-9]/i;

const FILE_EXTENSION = 'js|jsx|mjs|cjs|ts|tsx|py|rb|go|rs|java|kt|swift|cpp|cs|php|json|ya?ml|toml|xml|html?|css|scss|md|txt|csv|log|sh|ps1|bat|exe|dll|zip|rar|7z|tar|gz|pdf|png|jpe?g|gif|svg|webp|mp4|mp3|sql|db|ini|cfg|conf';

function keywordPattern(keyword: string): RegExp {
  const escaped = escapeRegExp(keyword);
  if (!ASCII_ONLY.test(keyword) && !ALNUM_EDGE.test(keyword[0]) && !ALNUM_EDGE.test(keyword[keyword.length - 1])) {
    return new RegExp(escaped, 'gi');
  }
  const before = ALNUM_EDGE.test(keyword[0]) ? '(?<![a-z0-9_])(?<![a-z]-)' : '';
  const after = ALNUM_EDGE.test(keyword[keyword.length - 1]) ? `(?![a-z0-9_])(?!-[a-z])(?!\\.(?:${FILE_EXTENSION})(?![a-z0-9]))` : '';
  return new RegExp(`${before}${escaped}${after}`, 'gi');
}

const NOT_A_REFUSAL = /漏|錯過|错过|錯失|错失|自己|親自|亲自|手動|手动|知道|曉得|晓得|(?<![a-z])(?:know|miss|myself|manually|ourselves)(?![a-z])/i;
const SPEAKER_BEFORE = /(?<![a-z])(?:i|we|they|he|she|i['’]d|we['’]d)\s+(?:really\s+|usually\s+|just\s+|honestly\s+)?$/i;

function refused(haystack: string, index: number): boolean {
  const negator = negatorBefore(haystack, index);
  if (!negator) return false;
  if (NOT_A_REFUSAL.test(haystack.slice(negator.end, index))) return false;
  return !SPEAKER_BEFORE.test(haystack.slice(Math.max(0, negator.start - 16), negator.start));
}

function mentions(haystack: string, keyword: string): boolean {
  for (const match of haystack.matchAll(keywordPattern(keyword))) {
    if (!refused(haystack, match.index ?? 0)) return true;
  }
  return false;
}

function withoutFalseFriends(haystack: string, patterns: readonly RegExp[] | undefined): string {
  return (patterns ?? []).reduce((text, pattern) => text.replace(pattern, (hit) => ' '.repeat(hit.length)), haystack);
}

function foldKeyword(word: string): string {
  return word.normalize('NFKC').trim().toLowerCase();
}

function keywordsFor(candidate: KeywordCandidate): string[] {
  const entry = findCatalogEntry(candidate.url);
  const words = [
    candidate.name,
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

export function matchConnectorKeywords(
  text: string,
  candidates: readonly KeywordCandidate[],
): string[] {
  const haystack = instructionLines(intentView(text).stripped);
  if (!haystack) return [];
  const bases = new Set(basesByName(haystack, candidates.filter(({ knowledge }) => knowledge),
    (message, name) => name.length >= MIN_KEYWORD_LENGTH && mentions(message, name),
    instructionLines(stripMaterial(text))).map(({ id }) => id));
  return candidates
    .filter((candidate) => candidate.connected && (candidate.knowledge ? bases.has(candidate.id) : names(haystack, candidate)))
    .map(({ id }) => id);
}

export interface ComposerConnectors {
  named: string[];
  attached: string[];
  forThisMessage: string[];
}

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
