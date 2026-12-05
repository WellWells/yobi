import AdmZip from 'adm-zip';
import { load } from 'cheerio';

export type DayKind = 'weekday' | 'offday';

export type DirectionTimes = Readonly<Record<string, readonly number[]>>;

export type StationTimetable = Readonly<Record<DayKind, DirectionTimes>>;

const TERMINI = [
  [/崁頂/u, 'V11'],
  [/漁人碼頭/u, 'V26'],
  [/紅樹林/u, 'V01'],
  [/雙城/u, 'K01'],
  [/十四張/u, 'K09'],
] as const;

export const TERMINUS_ZH: Readonly<Record<string, string>> = { V11: '崁頂', V26: '淡水漁人碼頭', V01: '紅樹林', K01: '雙城', K09: '十四張' };

const ONLY_WAY: Readonly<Record<string, string>> = { V11: 'V01', V26: 'V01', K01: 'K09', K09: 'K01' };

const SERVICE_DAY_STARTS_HOUR = 4;

function termini(text: string): string[] {
  return TERMINI.filter(([pattern]) => pattern.test(text)).map(([, code]) => code);
}

export function odtText(buffer: Buffer): string {
  let xml: string;
  try {
    xml = new AdmZip(buffer).readAsText('content.xml');
  } catch {
    throw new Error('New Taipei Metro timetable file is not an ODT');
  }
  if (!xml) throw new Error('New Taipei Metro timetable file has no content.xml');
  return xml
    .replace(/<\/text:(?:p|h)>|<text:line-break\/>/gu, '\n')
    .replace(/<text:tab\/>/gu, '\t')
    .replace(/<text:s(?: text:c="(\d+)")?\/>/gu, (_m, count?: string) => ' '.repeat(Number(count ?? 1)))
    .replace(/<[^>]+>/gu, '')
    .replace(/&lt;/gu, '<').replace(/&gt;/gu, '>').replace(/&quot;/gu, '"').replace(/&apos;/gu, "'").replace(/&amp;/gu, '&');
}

function dayKind(heading: string): DayKind | null {
  if (/假日|週六|週日/u.test(heading)) return 'offday';
  if (/平常日|平日/u.test(heading)) return 'weekday';
  return null;
}

function headingToward(heading: string): string | null | undefined {
  const at = heading.indexOf('往');
  if (at < 0) return undefined;
  const named = termini(heading.slice(at));
  return named.length === 1 ? named[0] : null;
}

function lineGroups(body: string): { minutes: number[]; toward?: string }[] {
  return body.split(/[，,；;]/u).flatMap((part) => {
    const at = part.indexOf('往');
    const digits = (at < 0 ? part : part.slice(0, at)).match(/\d{1,2}/gu) ?? [];
    if (!digits.length) return [];
    const named = at < 0 ? [] : termini(part.slice(at));
    if (named.length > 1) throw new Error(`Timetable line part "${part.trim()}" names two directions`);
    return [{ minutes: digits.map(Number), ...(named.length ? { toward: named[0] } : {}) }];
  });
}

export function parseStationTimetable(text: string, station: string): StationTimetable {
  const out: Record<DayKind, Record<string, Set<number>>> = { weekday: {}, offday: {} };
  let day: DayKind | null = null;
  let toward: string | null | undefined;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const hour = /^(\d{1,2})\s*時\s*[：:]?\s*(.*)$/u.exec(line);
    if (!hour) {
      const kind = dayKind(line);
      if (!kind) continue;
      day = kind;
      const named = headingToward(line);
      if (named !== undefined) toward = named;
      toward ??= ONLY_WAY[station] ?? null;
      continue;
    }
    if (!day) throw new Error(`Timetable hour line "${line}" comes before any 平常日 / 假日 heading`);
    const h = Number(hour[1]);
    if (h > 24) throw new Error(`Timetable hour line "${line}" has hour ${h}`);
    const base = (h < SERVICE_DAY_STARTS_HOUR ? h + 24 : h) * 60;
    for (const group of lineGroups(hour[2])) {
      const dir = group.toward ?? toward;
      if (!dir) throw new Error(`Timetable line "${line}" names no direction`);
      for (const m of group.minutes) {
        if (m > 59) throw new Error(`Timetable line "${line}" has minute ${m}`);
        (out[day][dir] ??= new Set()).add(base + m);
      }
    }
  }
  const sorted = (table: Record<string, Set<number>>): DirectionTimes =>
    Object.fromEntries(Object.entries(table).map(([dir, set]) => [dir, [...set].sort((a, b) => a - b)]));
  const result = { weekday: sorted(out.weekday), offday: sorted(out.offday) };
  if (!Object.keys(result.weekday).length || !Object.keys(result.offday).length) {
    throw new Error(`Timetable for ${station} lacks a 平常日 or a 假日 table`);
  }
  return result;
}

export interface TimetableFiles {
  previous?: string;
  latest: string;
  fromDay?: number;
}

export function parseTimetablePage(html: string): TimetableFiles {
  const $ = load(html);
  const content = $('#is-content');
  if (!content.length) throw new Error('New Taipei Metro timetable page has no content area');
  const found: { href: string; isNew: boolean }[] = [];
  let marked = false;
  for (const el of content.find('p, a').toArray()) {
    const node = $(el);
    if (el.tagName === 'p' && node.text().replace(/\s+/gu, '') === '新時刻表') marked = true;
    const href = el.tagName === 'a' ? node.attr('href') ?? '' : '';
    if (/\.odt$/iu.test(href) && !found.some((f) => f.href === href)) found.push({ href, isNew: marked });
  }
  if (!found.length) throw new Error('New Taipei Metro timetable page links no ODT file');
  if (found.length === 1) return { latest: found[0].href };
  const fresh = found.filter((f) => f.isNew);
  const old = found.filter((f) => !f.isNew);
  const day = /(\d{1,2})日起使用新時刻表/u.exec(content.text());
  if (fresh.length !== 1 || old.length !== 1 || !day) {
    throw new Error(`New Taipei Metro timetable page lists ${found.length} ODT files without saying which applies when`);
  }
  return { previous: old[0].href, latest: fresh[0].href, fromDay: Number(day[1]) };
}

export function effectiveFrom(day: number, uploadedOn: string): string {
  const [y, m] = uploadedOn.split('-').map(Number);
  const anchor = Date.parse(`${uploadedOn}T00:00:00Z`);
  const candidates = [-1, 0, 1].flatMap((offset) => {
    const at = new Date(Date.UTC(y, m - 1 + offset, day));
    return at.getUTCDate() === day ? [at] : [];
  });
  const best = candidates.reduce((a, b) => (Math.abs(b.getTime() - anchor) <= Math.abs(a.getTime() - anchor) ? b : a));
  return best.toISOString().slice(0, 10);
}
