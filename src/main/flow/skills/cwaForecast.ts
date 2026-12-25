import { load } from 'cheerio';
import { sendLog } from '../../helpers';
import { addDays, dateAtOffset, daysBetween, epochSecOf } from './dateSpan';
import { CWA_TOWN_IDS } from './cwaTowns';
import { BROWSER_UA } from './skillFetch';
import { TAIWAN_TOWNS } from './taiwanPlacesData';

export interface CwaHour {
  temp: number | null;
  feels: number | null;
  chance: number | null;
  code: number | null;
  wind: number | null;
}

export interface CwaRange { high: number; low: number; code: number | null }
export interface CwaDay { high: number; low: number; day: CwaRange; night: CwaRange }

export interface CwaForecast {
  hours: Map<string, CwaHour>;
  days: Map<string, CwaDay>;
}

const SITE = 'https://www.cwa.gov.tw/V8/C/W';
const TIMEOUT_MS = 8_000;
const WEEK_DAYS = 7;
const NEAREST_TOWN_KM = 5;

const PICTURE_CODES: ReadonlyArray<readonly [code: number, pictures: readonly number[]]> = [
  [0, [1]], [1, [2]], [2, [3, 4, 5]], [3, [6, 7]],
  [80, [8, 9, 10, 11, 19, 20, 29, 30, 31, 32, 38]], [61, [12, 13, 14, 39]],
  [95, [15, 16, 17, 18, 21, 22, 33, 34, 35, 36, 41]],
  [68, [23, 37]], [71, [42]], [45, [24, 25, 26, 27, 28]],
];
const CODE_OF_PICTURE = new Map(PICTURE_CODES.flatMap(([code, pictures]) => pictures.map((picture) => [picture, code] as const)));

function pictureCode(src: string | undefined): number | null {
  const number = /\/(\d{2})\.svg/.exec(src ?? '')?.[1];
  return number ? CODE_OF_PICTURE.get(Number(number)) ?? null : null;
}

function numberIn(text: string): number | null {
  const found = /-?\d+(?:\.\d+)?/.exec(text)?.[0];
  return found === undefined ? null : Number(found);
}

export function cwaTownAt(latitude: number, longitude: number): string | null {
  let best: { km: number; id: string } | null = null;
  for (const [county, town, lat, lon] of TAIWAN_TOWNS) {
    const km = Math.hypot((lat - latitude) * 111, (lon - longitude) * 111 * Math.cos((latitude * Math.PI) / 180));
    if (km <= NEAREST_TOWN_KM && (!best || km < best.km)) best = { km, id: CWA_TOWN_IDS[`${county}${town}`] };
  }
  return best?.id ?? null;
}

export const cwaCountyOf = (townId: string): string => (townId.startsWith('6') ? townId.slice(0, 2) : townId.slice(0, 5));

function dateOf(text: string, today: string): string | null {
  const found = /(\d{1,2})\/(\d{1,2})/.exec(text);
  if (!found) return null;
  const year = Number(today.slice(0, 4));
  const dates = [year - 1, year, year + 1].map((one) => `${one}-${found[1].padStart(2, '0')}-${found[2].padStart(2, '0')}`);
  const away = (date: string): number => Math.abs(daysBetween(today, date));
  return dates.sort((a, b) => away(a) - away(b))[0];
}

const hourKey = (at: number): string => `${dateAtOffset(at * 3_600, 0)} ${String(at % 24).padStart(2, '0')}`;

export function parseTownHours(html: string, today: string, imperial: boolean): Map<string, CwaHour> {
  const $ = load(`<table>${html}</table>`);
  const days = new Map<string, number>();
  $('thead th[id]').each((_, el) => {
    const day = /_D(\d+)$/.exec($(el).attr('id') ?? '')?.[1];
    const date = day && dateOf($(el).text(), today);
    if (day && date) days.set(day, epochSecOf(date) / 3_600);
  });
  const hoursOf = (headers: string): number[] => [...headers.matchAll(/_D(\d+)H(\d{2})(?!\d)/g)]
    .flatMap(([, day, hour]) => (days.has(day) ? [(days.get(day) as number) + Number(hour)] : []));
  const read = (row: string, value: (cell: ReturnType<typeof $>) => number | null): [hours: number[], value: number][] => $(`td[headers~="PC3_${row}"]`).toArray().flatMap((el) => {
    const [hours, found] = [hoursOf($(el).attr('headers') ?? ''), value($(el))];
    return hours.length > 0 && found !== null ? [[hours, found] as [number[], number]] : [];
  });

  const result = new Map<string, CwaHour>();
  const put = (at: number, field: keyof CwaHour, value: number): void => {
    const key = hourKey(at);
    const held = result.get(key) ?? { temp: null, feels: null, chance: null, code: null, wind: null };
    held[field] = value;
    result.set(key, held);
  };
  const block = (row: string, field: keyof CwaHour, value: (cell: ReturnType<typeof $>) => number | null): void => {
    for (const [hours, found] of read(row, value)) {
      const first = Math.min(...hours);
      for (let at = first; at <= Math.floor(first / 3) * 3 + 2; at += 1) put(at, field, found);
    }
  };
  const moment = (row: string, field: 'temp' | 'feels'): void => {
    const points = read(row, (cell) => numberIn(cell.find(imperial ? '.tem-F' : '.tem-C').text())).map(([[at], value]) => [at, value] as const).sort((a, b) => a[0] - b[0]);
    points.forEach(([at, value], i) => {
      const next = points[i + 1];
      const until = next && next[0] - at <= 3 ? next : [at + 3, value] as const;
      for (let hour = at; hour < until[0]; hour += 1) put(hour, field, Number((value + ((until[1] - value) * (hour - at)) / (until[0] - at)).toFixed(1)));
    });
  };
  block('Po', 'chance', (cell) => numberIn(cell.text()));
  block('Wx', 'code', (cell) => pictureCode(cell.find('img').attr('src')));
  block('MS', 'wind', (cell) => {
    const speed = numberIn(cell.text());
    return speed === null ? null : Math.round(speed * (imperial ? 2.237 : 3.6));
  });
  moment('T', 'temp');
  moment('AT', 'feels');
  for (const [key, hour] of result) if (hour.temp === null || hour.chance === null) result.delete(key);
  return result;
}

export function parseCountyWeek(html: string, today: string, imperial: boolean): Map<string, CwaDay> {
  const $ = load(`<table>${html}</table>`);
  const dates = $('thead th[scope="col"]').toArray().map((el) => dateOf($(el).text(), today));
  const part = (row: string): (CwaRange | null)[] => $(`tr.${row} td`).toArray().map((el) => {
    const degrees = [...$(el).find(imperial ? '.tem-F' : '.tem-C').text().matchAll(/(?<!\d)-?\d+/g)].map(([value]) => Number(value));
    return degrees.length === 2 ? { high: Math.max(...degrees), low: Math.min(...degrees), code: pictureCode($(el).find('img').attr('src')) } : null;
  });
  const [daytimes, nights] = [part('day'), part('night')];
  const result = new Map<string, CwaDay>();
  dates.forEach((date, i) => {
    const [day, night] = [daytimes[i], nights[i]];
    if (date && day && night) result.set(date, { high: Math.max(day.high, night.high), low: Math.min(day.low, night.low), day, night });
  });
  return result;
}

async function fetchPage(url: string, timeoutMs: number): Promise<string> {
  const res = await fetch(url, { headers: { 'User-Agent': BROWSER_UA }, signal: AbortSignal.timeout(Math.min(TIMEOUT_MS, Math.max(1_000, timeoutMs))) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

export async function readCwaForecast(
  place: { latitude: number; longitude: number },
  span: { from: string; to: string },
  imperial: boolean,
  nowSec: number,
  timeoutMs: number,
): Promise<CwaForecast | null> {
  const today = dateAtOffset(nowSec, 8 * 3_600);
  if (span.to < today || span.from > addDays(today, WEEK_DAYS)) return null;
  const town = cwaTownAt(place.latitude, place.longitude);
  if (!town) return null;
  const read = async <T>(page: string, parse: (html: string) => Map<string, T>): Promise<Map<string, T>> => {
    try {
      const found = parse(await fetchPage(`${SITE}/${page}`, timeoutMs));
      if (found.size === 0) throw new Error('nothing readable on the page');
      return found;
    } catch (err) {
      sendLog(`🌦️ [Flow] Weather: CWA ${page} unavailable (${err instanceof Error ? err.message : String(err)})`);
      return new Map();
    }
  };
  const [hours, days] = await Promise.all([
    read(`Town/MOD/3hr/${town}_3hr_PC.html`, (html) => parseTownHours(html, today, imperial)),
    read(`County/MOD/Week/${cwaCountyOf(town)}_Week_PC.html`, (html) => parseCountyWeek(html, today, imperial)),
  ]);
  return hours.size > 0 || days.size > 0 ? { hours, days } : null;
}
