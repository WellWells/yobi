import { readPdfLayout, type PdfLayout } from '../flow/skills/pdfText';
import { browserHeaders, RailHttpError, railFetch } from '../rail/railHttp';
import { addDays, DAY_MINUTES } from '../rail/railTime';
import { trainPath } from './metroDirections';
import type { MetroDeps, MetroServiceDay, MetroStation } from './metroTypes';
import { calendarKnown, isOffDay, isWeekdayHoliday } from './taiwanCalendar';
import { askTrtc } from './trtcApi';
import { onCircular, TRTC_STATIONS, trtcStationByCode } from './trtcStations';

const FILES = 'https://web.metro.taipei/img/ALL/timetables/';
const TIMETABLE_TTL_MS = 6 * 3_600_000;
const NOTICE_TTL_MS = 600_000;

export const trtcStationPage = (code: string, tab: 'timetable' | 'firstLast'): string =>
  `https://web.metro.taipei/pages2026/WebStation/${code}/${tab === 'timetable' ? 7 : 6}`;

export type TrtcDayType = 'weekday' | 'saturday' | 'holiday';

export interface TrtcTrain {
  minute: number;
  end: string;
}

export interface TrtcTimetable {
  since: string;
  days: Record<TrtcDayType, readonly TrtcTrain[]>;
}

export interface TrtcNotice {
  text: string;
  from: string;
  to: string;
}

const COLUMNS: readonly [RegExp, TrtcDayType][] = [[/^Weekdays/u, 'weekday'], [/^Saturday/u, 'saturday'], [/^Sunday/u, 'holiday']];
const SAME_LINE = 1.5;
const HOUR_WIDTH = 10;
const EARLIEST_HOUR = 4;

const lineOf = (code: string): string => code.replace(/\d.*$/u, '');
const LINE_NAMES: Readonly<Record<string, string>> = { R: '淡水信義線', G: '松山新店線', O: '中和新蘆線', BL: '板南線' };
const plain = (name: string): string => name.replaceAll('臺', '台');

function endsOf({ texts }: PdfLayout, ends: readonly string[], underlined: boolean): { full: string; short?: string } {
  const footnote = texts.find(({ text }) => text.includes('底線'))?.text;
  if (!underlined) {
    if (footnote || ends.length !== 1) throw new Error(`Trains to ${ends.join(' and ')}, and nothing says which`);
    return { full: ends[0] };
  }
  const said = /底線.*?(?:往|至)([^，。]+?)站/u.exec(footnote ?? '')?.[1];
  const line = lineOf(ends[0]);
  const short = TRTC_STATIONS.find(({ zh, lines }) => zh === said && lines.includes(line))?.codes.find((code) => lineOf(code) === line);
  const full = ends.filter((code) => code !== short);
  if (!short || full.length !== 1) throw new Error(`Underlined trains end at ${said ?? 'no station named'}`);
  return { full: full[0], short };
}

function sinceOf({ texts }: PdfLayout, station: string, ends: readonly string[]): string {
  const title = plain(texts.find(({ text }) => /[往至].+時刻表$/u.test(text))?.text ?? '');
  const named = title.startsWith(plain(station)) && /^站?[往至]/u.test(title.slice(station.length));
  if (!named || !ends.every((code) => title.includes(plain(trtcStationByCode(code)?.zh ?? code)))) {
    throw new Error(`Not the timetable of ${station} to ${ends.join(' and ')}: ${title || 'no title'}`);
  }
  const [, year, month, day] = texts.map(({ text }) => /^(\d{3})\.(\d{1,2})\.(\d{1,2})$/u.exec(text)).find(Boolean) ?? [];
  if (!year) throw new Error('A Taipei Metro timetable without the day it takes effect');
  return `${Number(year) + 1_911}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}

export function parseTrtcTimetable(layout: PdfLayout, station: string, ends: readonly string[]): TrtcTimetable | null {
  const { texts, rules } = layout;
  const heads = texts.filter(({ text }) => text === 'Hour').sort((a, b) => a.x - b.x);
  if (heads.length !== COLUMNS.length) return null;
  const since = sinceOf(layout, station, ends);
  const { full, short } = endsOf(layout, ends, rules.length > 0);
  let underlines = 0;
  const columns = heads.map((head, i) => {
    const right = heads[i + 1]?.x ?? Number.POSITIVE_INFINITY;
    const inColumn = texts.filter(({ x }) => x >= head.x - HOUR_WIDTH / 2 && x < right - HOUR_WIDTH / 2);
    const type = COLUMNS.find(([name]) => inColumn.some(({ text }) => name.test(text)))?.[1];
    const numbers = inColumn.filter(({ text, y }) => /^[\d\s]+$/u.test(text) && y < head.y);
    const hours = numbers.filter(({ x }) => x < head.x + HOUR_WIDTH).sort((a, b) => b.y - a.y);
    if (!numbers.every(({ text }) => /^[0-5]\d$/u.test(text)) || hours.some(({ text }, at) => at > 0 && Number(text) !== (Number(hours[at - 1].text) + 1) % 24)) {
      throw new Error('Taipei Metro timetable numbers do not add up');
    }
    const trains = numbers.filter(({ x }) => x >= head.x + HOUR_WIDTH).sort((a, b) => b.y - a.y || a.x - b.x).map(({ text, x, y }): TrtcTrain => {
      const hour = Number(hours.filter((one) => one.y >= y - SAME_LINE).at(-1)?.text ?? Number.NaN);
      const marked = rules.some((rule) => Math.abs(rule.x - x) < 2 && y - rule.y > 0 && y - rule.y < 4);
      if (marked) underlines++;
      return { minute: (hour < EARLIEST_HOUR ? hour * 60 + DAY_MINUTES : hour * 60) + Number(text), end: marked && short ? short : full };
    });
    return { type, trains };
  });
  const found = Object.fromEntries(columns.map(({ type, trains }) => [type, trains]));
  if (!COLUMNS.every(([, type]) => found[type]?.length)) throw new Error('Not the three days of a Taipei Metro timetable');
  if (columns.some(({ trains }) => trains.some(({ minute }, i) => !(minute > (trains[i - 1]?.minute ?? 0))))) throw new Error('Taipei Metro timetable times are not in order');
  if (underlines !== rules.length) throw new Error(`${rules.length} underlines, ${underlines} of them under a train`);
  return { since, days: found as TrtcTimetable['days'] };
}

const NOTICE_DAYS = /(?:(\d{1,2})月)?(\d{1,2})日(?:[至到~～-](?:(\d{1,2})月)?(\d{1,2})日)?/gu;
const NOTICE_JOINS = /^[、，,及和與]+$/u;
const NOTICE_SAYS = /^，?[將均皆都改]*採用?(平日|平常日|週六|週日)時刻表/u;
const NOTICE_TYPES: Readonly<Record<string, TrtcDayType>> = { 平日: 'weekday', 平常日: 'weekday', 週六: 'saturday', 週日: 'holiday' };

function announced(date: string, { text, from, to }: TrtcNotice): TrtcDayType | 'unclear' | undefined {
  if (date < from || date > to) return undefined;
  const day = Number(date.slice(5, 7)) * 100 + Number(date.slice(8));
  let month = 0;
  let found: TrtcDayType | 'unclear' | undefined;
  for (const sentence of text.replace(/（[^）]*）|\([^)]*\)|\s/gu, '').split(/[。；;]/u)) {
    let named = false;
    const days = [...sentence.matchAll(NOTICE_DAYS)];
    days.forEach((match, i) => {
      const [whole, m1, d1, m2, d2] = match;
      month = Number(m1 ?? month);
      const first = month * 100 + Number(d1);
      month = Number(m2 ?? month);
      const last = d2 ? month * 100 + Number(d2) : first;
      named ||= first <= last ? day >= first && day <= last : day >= first || day <= last;
      const after = sentence.slice(match.index + whole.length, days[i + 1]?.index);
      if (NOTICE_JOINS.test(after)) return;
      const says = NOTICE_SAYS.exec(after)?.[1];
      if (named) found = says ? NOTICE_TYPES[says] : found ?? 'unclear';
      named = false;
    });
  }
  return found;
}

export function trtcDayType(date: string, notice: TrtcNotice | null): { type: TrtcDayType; sure: boolean } {
  const said = notice ? announced(date, notice) : undefined;
  if (said && said !== 'unclear') return { type: said, sure: true };
  const saturday = new Date(`${date}T00:00:00Z`).getUTCDay() === 6;
  const type = !isOffDay(date) ? 'weekday' : saturday ? 'saturday' : 'holiday';
  const holiday = isWeekdayHoliday(date) || (saturday && isWeekdayHoliday(addDays(date, -1)));
  return { type, sure: !said && calendarKnown(date) && !holiday };
}

interface TimetableFile {
  name: string;
  ends: string[];
}

async function timetableFiles(sid: string, deps: MetroDeps): Promise<TimetableFile[]> {
  const listed = await askTrtc(deps.fetchFn, 'timetableinfo', { SID: sid, Lang: 'tw' }, deps.signal);
  if (!Array.isArray(listed)) throw new Error('Taipei Metro gave no list of timetables');
  return (listed as { Direction?: unknown; FileName?: unknown }[]).flatMap(({ Direction, FileName }) => {
    const ends = String(Direction ?? '').match(/[A-Z]+\d{2}A?/gu);
    return ends && typeof FileName === 'string' && /^[\w-]+\.pdf$/iu.test(FileName) ? [{ name: FileName, ends }] : [];
  });
}

async function noticeNow(sid: string, deps: MetroDeps): Promise<TrtcNotice | null> {
  const said = await askTrtc(deps.fetchFn, 'timetablealerttext', { SID: sid, Lang: 'tw' }, deps.signal);
  const { AlertShow, AlertText, AlertStartDatetime, AlertEndDatetime } = (said ?? {}) as Record<string, unknown>;
  return AlertShow === true ? { text: String(AlertText ?? ''), from: String(AlertStartDatetime ?? '').slice(0, 10), to: String(AlertEndDatetime ?? '').slice(0, 10) } : null;
}

async function readFile(station: string, { name, ends }: TimetableFile, { fetchFn, signal }: MetroDeps): Promise<TrtcTimetable | null> {
  const url = `${FILES}${name}`;
  const res = await railFetch(fetchFn, url, { headers: browserHeaders(url) }, signal);
  if (!res.ok) throw new RailHttpError(res.status, url);
  return parseTrtcTimetable(await readPdfLayout(new Uint8Array(await res.arrayBuffer())), station, ends);
}

export async function trtcServiceDay(from: MetroStation, to: MetroStation, date: string, deps: MetroDeps): Promise<MetroServiceDay | null> {
  if (onCircular(from) && onCircular(to)) return null;
  const sid = from.ref ?? '';
  const goesThere = (end: string): boolean => trainPath('trtc', from.codes, end).slice(1).some((code) => to.codes.includes(code));
  const files = await deps.memo(`trtc-timetables-${sid}`, TIMETABLE_TTL_MS, () => timetableFiles(sid, deps));
  const file = files.find(({ ends }) => ends.some(goesThere));
  if (!file) return null;
  const [table, notice] = await Promise.all([
    deps.memo(`trtc-timetable-${file.name}`, TIMETABLE_TTL_MS, () => readFile(from.zh, file, deps)),
    deps.memo(`trtc-timetable-notice-${sid}`, NOTICE_TTL_MS, () => noticeNow(sid, deps)).catch(() => null),
  ]);
  if (!table || date < table.since) return null;
  const { type, sure } = trtcDayType(date, notice);
  const line = LINE_NAMES[lineOf(file.ends[0])];
  return {
    ...(line ? { line } : {}),
    trains: table.days[type].filter(({ end }) => goesThere(end)).map(({ minute, end }) => ({ minute, type: `往${trtcStationByCode(end)?.zh ?? end}` })),
    ...(sure ? {} : { guess: true }),
  };
}
