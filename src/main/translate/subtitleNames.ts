import * as path from 'node:path';
import { SUBTITLE_FLAG_TOKENS, isLanguageTag } from '../../shared/subtitleTags';

const PRIMARY_ALIASES: Readonly<Record<string, string>> = {
  eng: 'en', english: 'en',
  chi: 'zh', zho: 'zh', chs: 'zh', cht: 'zh', cn: 'zh', tw: 'zh', hk: 'zh', chinese: 'zh',
  jpn: 'ja', jp: 'ja', japanese: 'ja', kor: 'ko', kr: 'ko', korean: 'ko',
  fre: 'fr', fra: 'fr', ger: 'de', deu: 'de', spa: 'es', por: 'pt', ita: 'it', rus: 'ru',
  ara: 'ar', tha: 'th', vie: 'vi', ind: 'id', may: 'ms', msa: 'ms', hin: 'hi', tur: 'tr',
  pol: 'pl', dut: 'nl', nld: 'nl', swe: 'sv', nor: 'no', nb: 'no', dan: 'da', fin: 'fi',
  heb: 'he', gre: 'el', ell: 'el', cze: 'cs', ces: 'cs', hun: 'hu', rum: 'ro', ron: 'ro', ukr: 'uk', fil: 'tl',
};

function primaryOf(tag: string): string {
  const primary = tag.toLowerCase().split('-')[0];
  return PRIMARY_ALIASES[primary] ?? primary;
}

interface SplitName {
  base: string[];
  language: string | null;
  flags: string[];
  ext: string;
}

function isNameLanguageTag(segment: string): boolean {
  if (!isLanguageTag(segment)) return false;
  return segment === segment.toLowerCase() || segment.includes('-') || segment.length >= 3;
}

function nameParts(file: string): { parts: string[]; ext: string } {
  const name = path.basename(file);
  const ext = path.extname(name);
  return { parts: name.slice(0, name.length - ext.length).split('.'), ext };
}

function splitName(file: string): SplitName {
  const { parts, ext } = nameParts(file);
  const flags: string[] = [];
  while (parts.length > 1 && SUBTITLE_FLAG_TOKENS.has(parts[parts.length - 1].toLowerCase())) flags.unshift(parts.pop() ?? '');
  const language = parts.length > 1 && isNameLanguageTag(parts[parts.length - 1]) ? parts.pop() ?? null : null;
  return { base: parts, language, flags, ext };
}

export function translatedFileName(source: string, toTag: string, fromTag?: string | null): string {
  const { base, language, flags, ext } = splitName(source);
  const drop = language !== null && (!fromTag || primaryOf(language) === primaryOf(fromTag));
  const kept = language !== null && !drop ? [language] : [];
  return `${[...base, ...kept, toTag, ...flags].join('.')}${ext}`;
}

export function namedInLanguage(file: string, tag: string): boolean {
  const wanted = tag.toLowerCase();
  const { parts } = nameParts(file);
  parts[parts.length - 1] = parts[parts.length - 1].replace(/ \(\d+\)$/, '');
  while (parts.length > 1) {
    const last = (parts.pop() ?? '').toLowerCase();
    const flag = SUBTITLE_FLAG_TOKENS.has(last);
    if (last === wanted && !(flag && parts.length > 1 && isNameLanguageTag(parts[parts.length - 1]))) return true;
    if (!flag) return false;
  }
  return false;
}
