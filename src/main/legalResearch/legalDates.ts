import { chineseNumber } from '../twLaw/lawText';
import type { LegalJurisdiction } from './officialSources';

export interface LawQuery { jurisdiction: LegalJurisdiction; query: string; asOf?: string }

const NUMERAL = '[0-9零〇○一二三四五六七八九十百千]';
const ROC_OR_GREGORIAN = new RegExp(`(?<![0-9零〇○一二三四五六七八九十百千])(?:(中華民國|民國|西元|公元)\\s*)?(${NUMERAL}{1,7})\\s*(?:年(度)?(?:\\s*(${NUMERAL}{1,3})\\s*月(?:\\s*(${NUMERAL}{1,3})\\s*[日號])?)?|([./-])\\s*(\\d{1,2})(?:[./-]\\s*(\\d{1,2}))?)(?!\\d)`, 'g');
const DIGITS = '零一二三四五六七八九';

export function dateNumber(text: string): number | null {
  if (/^\d+$/.test(text)) return Number(text);
  const normalized = text.replace(/[〇○]/g, '零');
  if ([...normalized].every((ch) => DIGITS.includes(ch))) return Number([...normalized].map((ch) => DIGITS.indexOf(ch)).join(''));
  return chineseNumber(normalized);
}

function isoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

interface Period { from: string; to: string }

function eventPeriods(facts: string): Period[] {
  const input = facts.normalize('NFKC');
  const periods = new Map<string, Period>();
  for (const match of input.matchAll(ROC_OR_GREGORIAN)) {
    const [, era, rawYear, fiscal, m1, d1, separator, m2, d2] = match;
    const tail = input.slice(match.index + match[0].length).trimStart();
    if (/^(?:[\p{Script=Han}]{0,10}字第|度?[\p{Script=Han}]{0,8}字\s*第)/u.test(tail)) continue;
    if (/^(?:出生|生まれ|生於)/.test(tail) && /(?:目前|現在|如今|今天)/.test(input)) continue;
    const yearNumber = dateNumber(rawYear);
    if (!yearNumber) continue;
    const roc = era?.endsWith('民國') || (!era && yearNumber >= 100 && yearNumber <= 199 && (Boolean(m1 || fiscal || separator) || !/^(?:後|前|之久)/.test(tail)));
    const year = yearNumber + (roc ? 1911 : 0);
    if (year < 1800 || year > 2500) continue;
    const monthRaw = m1 ?? m2;
    const dayRaw = d1 ?? d2;
    const month = monthRaw ? dateNumber(monthRaw) : undefined;
    if (monthRaw && (!month || month > 12)) continue;
    const last = month ? new Date(Date.UTC(year, month, 0)).getUTCDate() : 31;
    const day = dayRaw ? dateNumber(dayRaw) : undefined;
    if (dayRaw && (!day || day > last)) continue;
    const period = { from: isoDate(year, month ?? 1, day ?? 1), to: isoDate(year, month ?? 12, day ?? last) };
    periods.set(JSON.stringify(period), period);
  }
  return [...periods.values()];
}

export function scopeLegalDates<T extends LawQuery>(facts: string, queries: readonly T[]): Array<T & { asOf?: string }> {
  const periods = eventPeriods(facts);
  if (!periods.length) return [...queries];
  const now = /現在|目前|今日|今天|如今|現行|current(?:ly)?|today/i.test(facts);
  const historic = /當時|當年|彼時|彼年|那時|那年|當日|當天|舊法|歷史|比較|修法前|生效前|適用何法|[年月日]的(?:規定|法律)|在.+時(?:是否|有無)|at the time|then applicable/i.test(facts);
  const pastEvent = /發生|事故|受傷|遭|被(?:解僱|解聘|終止|開除|裁罰)|滿.{0,8}歲|違規|侵害|違約|繼承開始|成立時/.test(facts);
  const currentOnly = now && !historic;
  return queries.flatMap((q): Array<T & { asOf?: string }> => {
    if (q.jurisdiction !== 'TW') return [q];
    if (currentOnly) {
      const result = { ...q };
      delete result.asOf;
      return [result];
    }
    if (!historic && !pastEvent && !q.asOf) return [q];
    if (periods.length > 1 && q.asOf && periods.some((p) => p.from <= q.asOf! && q.asOf! <= p.to)) return [q];
    if (now && !q.asOf) return [q];
    const selected = periods.length === 1 ? periods : /比較|對照|前後|分別|compare/i.test(facts) ? periods : [];
    const dates = [...new Set(selected.flatMap((p) => [p.from, p.to]))].sort();
    if (!dates.length) return [];
    return [...new Set([dates[0], dates[dates.length - 1]])].map((asOf) => ({ ...q, asOf }));
  }).slice(0, 6);
}
