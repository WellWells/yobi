import { browserHeaders, railJson } from '../rail/railHttp';
import type { FetchFn } from '../rail/railHttp';
import { DAY_MINUTES } from '../rail/railTime';
import type { LegQuote, LineStatus, MetroDeps, MetroInterval, MetroStation, NetworkSource, QuoteWhen, StatusSource, TicketPrice } from './metroTypes';
import { stationNode } from './metroTypes';
import { TMRT_LINE_NAME, TMRT_TERMINALS, tidyTmrtName, tmrtIndex } from './tmrtStations';
import { calendarKnown, isOffDay, isWeekdayHoliday } from './taiwanCalendar';

const API = 'https://www.tmrt.com.tw/api/public/';
export const TMRT_HOME = 'https://www.tmrt.com.tw/';
export const TMRT_FARE_PAGE = 'https://www.tmrt.com.tw/metro-life/ride-time-and-fare';
export const TMRT_FIRST_LAST_PAGE = 'https://www.tmrt.com.tw/metro-life/first-last-train';

const DAY_MS = 86_400_000;
const SITES_TTL_MS = 12 * 3_600_000;
const STATUS_TTL_MS = 60_000;
const SMALL_HOURS = 180;

export const TMRT_CONCESSION_KIND = '敬老卡、愛心卡、愛心陪伴卡';

export type TmrtDayType = 'weekday' | 'holiday';
export type TmrtDirection = 'south' | 'north';

export interface TmrtTimes {
  first: number;
  last?: number;
}

export interface TmrtHeadway {
  peak: number;
  offPeak: number;
  lateNight: number;
}

export interface TmrtSite {
  id: string;
  code: string;
  zh: string;
  en: string;
  trains: Record<TmrtDayType, Partial<Record<TmrtDirection, TmrtTimes>>>;
  headway: Record<TmrtDayType, TmrtHeadway>;
  peakRemark: Partial<Record<TmrtDayType, string>>;
  serviceRemark?: string;
}

export interface TmrtFare {
  card: number;
  single: number;
  concession?: number;
  minutes?: number;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function times(row: Record<string, unknown>, first: string, last: string): TmrtTimes | undefined {
  const start = num(row[first]) ?? 0;
  if (start <= 0) return undefined;
  const end = num(row[last]);
  if (end === undefined) return { first: start };
  return { first: start, last: end < SMALL_HOURS ? end + DAY_MINUTES : end };
}

function headway(row: Record<string, unknown>, day: 'Weekday' | 'Holiday'): TmrtHeadway {
  const seconds = (band: string) => (num(row[`${band}Minute${day}`]) ?? 0) * 60 + (num(row[`${band}Second${day}`]) ?? 0);
  return { peak: seconds('Peak'), offPeak: seconds('OffPeak'), lateNight: seconds('LateNight') };
}

function peakRemarks(text: unknown): Partial<Record<TmrtDayType, string>> {
  const lines = typeof text === 'string' ? text.split(/\r?\n/u).map((line) => line.trim()) : [];
  const weekday = lines.find((line) => line.startsWith('平日'));
  const holiday = lines.find((line) => line.startsWith('假日'));
  return { ...(weekday ? { weekday } : {}), ...(holiday ? { holiday } : {}) };
}

export function parseTmrtSites(json: unknown): TmrtSite[] {
  if (!Array.isArray(json) || json.length === 0) throw new Error('Taichung MRT station list is empty');
  const rows = json.map(record).filter((row) => typeof row.ID === 'string' && typeof row.SiteCode === 'string');
  if (rows.length === 0) throw new Error('Taichung MRT station list has no stations');
  rows.sort((a, b) => (num(a.SequenceNo) ?? 0) - (num(b.SequenceNo) ?? 0));
  return rows.map((row) => {
    const remark = typeof row.ServiceRemark === 'string' ? row.ServiceRemark.trim() : '';
    const trains = (day: 'Weekday' | 'Holiday') => {
      const south = times(row, `First${day}Time`, `Last${day}Time`);
      const north = times(row, `First${day}TimeU`, `Last${day}TimeU`);
      return { ...(south ? { south } : {}), ...(north ? { north } : {}) };
    };
    return {
      id: String(row.ID),
      code: String(row.SiteCode).trim(),
      zh: tidyTmrtName(String(row.SiteName ?? '')),
      en: tidyTmrtName(String(row.SiteNameEn ?? '')),
      trains: { weekday: trains('Weekday'), holiday: trains('Holiday') },
      headway: { weekday: headway(row, 'Weekday'), holiday: headway(row, 'Holiday') },
      peakRemark: peakRemarks(row.TimeRemarkWeb),
      ...(remark ? { serviceRemark: remark } : {}),
    };
  });
}

export function parseTmrtFare(json: unknown): TmrtFare {
  const row = record(Array.isArray(json) ? json[0] : json);
  const card = num(row.ElectronicFare);
  const single = num(row.GeneralFare);
  if (card === undefined || single === undefined || card <= 0) throw new Error('Taichung MRT fare answer has no fare');
  const concession = num(row.RespectFare);
  const minutes = num(row.SpendTime);
  return { card, single, ...(concession !== undefined ? { concession } : {}), ...(minutes !== undefined && minutes > 0 ? { minutes } : {}) };
}

export function parseTmrtStatus(json: unknown, source: string): LineStatus[] {
  const row = record(json);
  const text = typeof row.RunStatus === 'string' ? row.RunStatus.trim() : '';
  if (!text) throw new Error('Taichung MRT status answer has no status');
  const color = typeof row.RunColor === 'string' ? row.RunColor.toLowerCase() : '';
  const normal = color === 'green' ? true : color === 'yellow' || color === 'red' ? false : null;
  return [{ operator: 'tmrt', line: '臺中捷運', normal, text, source }];
}

async function getApi(fetchFn: FetchFn, path: string, signal?: AbortSignal): Promise<unknown> {
  const url = `${API}${path}`;
  return railJson(fetchFn, url, { headers: browserHeaders(url, { Accept: 'application/json' }) }, signal);
}

export async function fetchTmrtSites(fetchFn: FetchFn, signal?: AbortSignal): Promise<TmrtSite[]> {
  return parseTmrtSites(await getApi(fetchFn, 'Site/AllSite', signal));
}

export async function fetchTmrtFare(fetchFn: FetchFn, fromId: string, toId: string, signal?: AbortSignal): Promise<TmrtFare> {
  return parseTmrtFare(await getApi(fetchFn, `FareTime/${encodeURIComponent(fromId)}?stop=${encodeURIComponent(toId)}`, signal));
}

export function tmrtDayType(date: string): TmrtDayType {
  return isOffDay(date) ? 'holiday' : 'weekday';
}

export function tmrtDayNote(date: string): string | undefined {
  if (!calendarKnown(date)) {
    return `Read as ${tmrtDayType(date) === 'weekday' ? '平日 (Mon–Fri)' : '假日'} from the weekday: the official holiday calendar for ${date.slice(0, 4)} is not bundled, so national holidays (which run the 假日 service) could not be checked.`;
  }
  return isWeekdayHoliday(date) ? `${date} is a national holiday on the official office calendar, so Taichung MRT runs its 假日 service.` : undefined;
}

function clock(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

function gap(seconds: number): string {
  const min = Math.floor(seconds / 60);
  const sec = seconds % 60;
  return sec > 0 ? `${min} min ${sec} s` : `${min} min`;
}

export function tmrtHeadwayNote(site: TmrtSite, day: TmrtDayType): string {
  const { peak, offPeak, lateNight } = site.headway[day];
  const label = day === 'weekday' ? '平日' : '假日';
  const remark = site.peakRemark[day];
  return `Taichung MRT publishes no timetable; trains run every ${gap(peak)} at peak, ${gap(offPeak)} off-peak and ${gap(lateNight)} late at night (${label})${remark ? `. ${remark}` : '.'}`;
}

export function tmrtInterval(site: TmrtSite, day: TmrtDayType): MetroInterval | undefined {
  const { peak, offPeak, lateNight } = site.headway[day];
  if (offPeak <= 0) return undefined;
  const hours = [...(site.peakRemark[day] ?? '').matchAll(/(\d{1,2}:\d{2})\s*[-–~～]\s*(\d{1,2}:\d{2})/gu)].map(([, from, to]) => `${from}–${to}`);
  return {
    offPeak: offPeak / 60, ...(peak > 0 ? { peak: peak / 60 } : {}), ...(lateNight > 0 ? { late: lateNight / 60 } : {}), ...(hours.length > 0 ? { peakHours: hours } : {}),
  };
}

function stationOf(station: MetroStation): { id: string; index: number } {
  const index = tmrtIndex(station);
  if (index < 0 || !station.ref) throw new Error(`${station.zh} is not a Taichung MRT station`);
  return { id: station.ref, index };
}

function reason(result: PromiseSettledResult<unknown>): string {
  return result.status === 'rejected' ? (result.reason instanceof Error ? result.reason.message : String(result.reason)) : 'no answer';
}

async function quote(from: MetroStation, to: MetroStation, when: QuoteWhen, deps: MetroDeps): Promise<LegQuote> {
  const start = stationOf(from);
  const stop = stationOf(to);
  if (start.id === stop.id) throw new Error(`${from.zh} to ${to.zh} is the same Taichung MRT station`);
  const { fetchFn, memo, signal } = deps;
  const [fareResult, sitesResult] = await Promise.allSettled([
    memo(`tmrt-fare-${start.id}-${stop.id}`, DAY_MS, () => fetchTmrtFare(fetchFn, start.id, stop.id, signal)),
    memo('tmrt-sites', SITES_TTL_MS, () => fetchTmrtSites(fetchFn, signal)),
  ]);
  if (fareResult.status === 'rejected') throw new Error(`Taichung MRT gave no fare from ${from.zh} to ${to.zh}: ${reason(fareResult)}`);
  const fare = fareResult.value;
  const direction: TmrtDirection = stop.index > start.index ? 'south' : 'north';
  const day = tmrtDayType(when.date);
  const site = sitesResult.status === 'fulfilled' ? sitesResult.value.find((s) => s.id === start.id) : undefined;
  const trains = site?.trains[day][direction];
  const headway = site && tmrtInterval(site, day);
  const tickets: TicketPrice[] = fare.concession !== undefined ? [{ kind: TMRT_CONCESSION_KIND, ntd: fare.concession }] : [];
  const notes: string[] = [];
  if (site) notes.push(tmrtHeadwayNote(site, day));
  else notes.push(`First/last train and headway unavailable: Taichung MRT's station list did not answer (${reason(sitesResult)}).`);
  const dayNote = tmrtDayNote(when.date);
  if (dayNote) notes.push(dayNote);
  const arrivalRemark = sitesResult.status === 'fulfilled' ? sitesResult.value.find((s) => s.id === stop.id)?.serviceRemark : undefined;
  if (arrivalRemark) notes.push(arrivalRemark);
  return {
    network: 'tmrt',
    from: stationNode(from),
    to: stationNode(to),
    fare: fare.card,
    ...(fare.single !== fare.card ? { singleTicket: fare.single } : {}),
    ...(tickets.length > 0 ? { tickets } : {}),
    ...(fare.minutes !== undefined ? { minutes: fare.minutes } : {}),
    route: `${TMRT_LINE_NAME}（往${TMRT_TERMINALS[direction]}）`,
    ...(trains ? { firstTrain: clock(trains.first) } : {}),
    ...(trains?.last !== undefined ? { lastTrain: clock(trains.last) } : {}),
    ...(headway ? { headway } : {}),
    notes,
    sources: site ? [TMRT_FARE_PAGE, TMRT_FIRST_LAST_PAGE] : [TMRT_FARE_PAGE],
  };
}

export const tmrtSource: NetworkSource = { network: 'tmrt', quote };

export const tmrtStatus: StatusSource = {
  operator: 'tmrt',
  status: (deps) => deps.memo('tmrt-status', STATUS_TTL_MS, async () => parseTmrtStatus(await getApi(deps.fetchFn, 'runstatus', deps.signal), TMRT_HOME)),
};
