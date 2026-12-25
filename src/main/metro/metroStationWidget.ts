import { METRO_DAY_END, type MetroGap, type MetroHeadway, type MetroLine, type MetroWay, type MetroWidget } from '../../shared/widgets/metro';
import { NotPublishedError } from '../rail/railData';
import { addDays, clockMinutes, DAY_MINUTES, type TaipeiClock } from '../rail/railTime';
import { NETWORK_INFO } from './metroNetworks';
import type { BoardDeps, ReadWay } from './metroStationBoard';
import { stationNode, type LegQuote, type MetroServiceDay, type MetroStation, type QuoteWhen } from './metroTypes';

export const SMALL_HOURS = METRO_DAY_END - DAY_MINUTES;

export interface StationQuestion {
  stations: readonly MetroStation[];
  read: readonly ReadWay[];
  when: QuoteWhen;
  timed: boolean;
  clock: TaipeiClock;
  readAt: number;
}

const stationName = (name: string): string => name.replace(/^往/u, '');
const sameName = (a: string, b: string): boolean => a.replaceAll('臺', '台') === b.replaceAll('臺', '台');

function minutesOf(text: string | undefined): number | undefined {
  const minutes = text === undefined ? Number.NaN : clockMinutes(text);
  return Number.isFinite(minutes) && minutes < 2 * DAY_MINUTES ? minutes : undefined;
}

function lastOf(quote: LegQuote | undefined, first: number | undefined): number | undefined {
  const last = minutesOf(quote?.lastTrain);
  return last !== undefined && last < (first ?? SMALL_HOURS) ? last + DAY_MINUTES : last;
}

function headwayOf({ headway }: LegQuote): MetroHeadway | undefined {
  if (!headway) return undefined;
  const { peak, offPeak, late, peakHours } = headway;
  return { ...(peak ? { p: peak } : {}), o: offPeak, ...(late ? { l: late } : {}), ...(peakHours?.length ? { t: [...peakHours] } : {}) };
}

function trainsOf(day: MetroServiceDay): Pick<MetroWay, 'w' | 'y' | 'ks'> {
  if (day.trains.length === 0) return {};
  const trains = [...day.trains].sort((a, b) => a.minute - b.minute);
  const kinds = [...new Set(trains.map(({ type }) => type ?? ''))];
  const named = kinds.length > 1 && !kinds.includes('');
  return { w: trains.map(({ minute }) => minute), ...(named ? { y: trains.map(({ type }) => kinds.indexOf(type ?? '')), ks: kinds } : {}) };
}

function headOf({ station, direction }: ReadWay, i: number, deps: BoardDeps): Pick<MetroWay, 'l' | 'c' | 'i' | 'to' | 'ring'> {
  const { line, via, ends, ringWay } = direction;
  return {
    l: `${station.network}:${line}` as MetroLine,
    c: station.codes.find((code) => code.replace(/\d.*$/u, '') === line) ?? station.codes[0],
    i, to: (ringWay ? [via] : ends).map((code) => deps.stationByCode(station.network, code)?.zh ?? code), ...(ringWay ? { ring: ringWay } : {}),
  };
}

function nextOf({ quote }: ReadWay, to: readonly string[], listed: boolean, after: number): MetroWay['x'] {
  const [next] = quote?.departures ?? [];
  const live = next?.inMinutes !== undefined;
  const minute = minutesOf(next?.time);
  if (!next || minute === undefined || (listed && !live) || minute + after >= METRO_DAY_END) return undefined;
  const toward = next.toward && stationName(next.toward);
  return { d: minute + after, ...(toward && !(to.length === 1 && sameName(to[0], toward)) ? { to: toward } : {}), ...(live ? { v: 1 } : {}) };
}

async function wayOn(on: string, way: ReadWay, question: StationQuestion, deps: BoardDeps): Promise<MetroWay> {
  const { station, target } = way;
  const { when, clock } = question;
  const head = headOf(way, question.stations.indexOf(station), deps);
  if (!way.quote || !target) return { ...head, g: ['failed'] };
  const source = deps.sources[station.network];
  const quote = on === when.date ? way.quote : await source.quote(station, target, { date: on, minutes: DAY_MINUTES / 2, isNow: false }, deps).catch(() => undefined);
  const gaps: MetroGap[] = [];
  const day = await source.serviceDay?.(station, target, on, deps).catch((err: unknown) => {
    gaps.push(err instanceof NotPublishedError ? 'far' : 'part');
    return null;
  });
  const trains = day ? trainsOf(day) : {};
  if (trains.w && day?.guess) gaps.push('guess');
  const first = minutesOf(quote?.firstTrain);
  const last = lastOf(quote, first);
  if (station.network === 'trtc' && !trains.w && on > clock.date && (first ?? last) !== undefined) gaps.push('today');
  const next = when.isNow ? nextOf(way, head.to, trains.w !== undefined, on === when.date ? 0 : DAY_MINUTES) : undefined;
  const headway = quote && headwayOf(quote);
  const known = trains.w !== undefined || (first ?? last) !== undefined || next !== undefined || headway !== undefined;
  if (!known && !gaps.includes('far')) return { ...head, g: ['failed'] };
  return {
    ...head, ...trains, ...(first !== undefined ? { f: first } : {}), ...(last !== undefined ? { e: last } : {}),
    ...(next ? { x: next } : {}), ...(headway ? { h: headway } : {}), ...(gaps.length > 0 ? { g: gaps } : {}),
  };
}

async function boardOn(on: string, at: number | undefined, question: StationQuestion, deps: BoardDeps): Promise<MetroWidget | null> {
  const { stations, read, readAt } = question;
  const ways = await Promise.all(read.map((way) => wayOn(on, way, question, deps)));
  if (!ways.some(({ w, f, e, x, h }) => [w, f, e, x, h].some((one) => one !== undefined))) return null;
  return {
    k: 'metro', v: 1, q: { k: 'metro', s: stations.map(stationNode) }, n: stations.map(({ zh }) => zh), d: on, r: readAt, ...(at !== undefined ? { at } : {}), w: ways,
  };
}

export async function listStation(question: StationQuestion, deps: BoardDeps): Promise<MetroWidget | null> {
  const { stations, when, timed } = question;
  if (new Set(stations.map(({ network }) => NETWORK_INFO[network].region)).size > 1) return null;
  if (when.minutes < SMALL_HOURS && (when.isNow || timed)) {
    const at = when.minutes + DAY_MINUTES;
    const night = await boardOn(addDays(when.date, -1), timed ? at : undefined, question, deps);
    if (night?.w.some(({ w, e, x }) => x !== undefined || (w?.at(-1) ?? -1) >= at || (e ?? -1) >= at)) return night;
  }
  return boardOn(when.date, timed ? when.minutes : undefined, question, deps);
}
