import type { MetroDeparture, MetroDeps, QuoteWhen } from './metroTypes';
import { browserHeaders, railJson } from '../rail/railHttp';
import { clockMinutes, taipeiClock } from '../rail/railTime';
import { BOARD_TTL_MS, LRT_BOARD_PAGES, hhmm, record } from './ntmetroLive';
import { DANHAI_BLUE, DANHAI_GREEN } from './ntmetroStations';
import { TERMINUS_ZH } from './ntmetroTimetableParse';

export const DANHAI_BOARD_SCRIPT = 'https://trainstatus.ntmetro.com.tw/roadmap/js/danhai.js';
const BOARD_DATA = 'https://trainstatus.ntmetro.com.tw/roadmap/danhai_data.php';
const GREEN = 3;
const BLUE = 4;
const STOP_SECONDS = 30;
const MAX_AGE_MINUTES = 2;
const MAX_EARLY_SECONDS = 120;
const TRUSTED_MINUTES = { from: 6 * 60 + 3, until: 23 * 60 + 45 } as const;

export interface DanhaiRun {
  route: number;
  inbound: boolean;
  stations: readonly string[];
  seconds: readonly number[];
}

export const DANHAI_RUNS: readonly DanhaiRun[] = [
  { route: GREEN, inbound: false, stations: DANHAI_GREEN, seconds: [130, 90, 105, 75, 50, 125, 145, 100, 130, 140] },
  { route: BLUE, inbound: false, stations: DANHAI_BLUE, seconds: [130, 95, 110, 75, 60, 125, 115, 95, 140, 165, 215] },
  { route: GREEN, inbound: true, stations: [...DANHAI_GREEN].reverse(), seconds: [140, 210, 100, 105, 120, 50, 70, 110, 95, 150] },
  { route: BLUE, inbound: true, stations: [...DANHAI_BLUE].reverse(), seconds: [210, 155, 170, 130, 105, 120, 60, 70, 110, 100, 145] },
];

export interface DanhaiCar {
  route: number;
  inbound: boolean;
  station: string;
  seconds: number;
  onTrip: boolean;
}

export interface DanhaiBoard {
  updated: number;
  cars: DanhaiCar[];
  departures: { from: string; route: number; minutes: number }[];
}

interface Leg {
  inbound: boolean;
  route?: number;
}

const TERMINUS_DEPARTURES = [
  ['v01_green_next', 'V01', GREEN],
  ['v01_blue_next', 'V01', BLUE],
  ['v11_next', 'V11', GREEN],
  ['v26_next', 'V26', BLUE],
] as const;

function runOf(route: number, inbound: boolean): DanhaiRun | undefined {
  return DANHAI_RUNS.find((run) => run.route === route && run.inbound === inbound);
}

function parseCar(value: unknown): DanhaiCar[] {
  const row = record(value);
  if (!row || typeof row.time !== 'number') return [];
  if (row.direction !== 'up' && row.direction !== 'down') return [];
  const route = row.color === 'blue' ? BLUE : row.color === 'green' ? GREEN : 0;
  const inbound = row.direction === 'down';
  const station = String(row.station);
  if (!runOf(route, inbound)?.stations.includes(station)) return [];
  const onTrip = row.stale !== true && typeof row.match_dev_sec === 'number' && row.match_dev_sec >= -MAX_EARLY_SECONDS;
  return [{ route, inbound, station, seconds: Math.max(0, row.time), onTrip }];
}

export function parseDanhaiBoard(json: unknown): DanhaiBoard {
  const body = record(json);
  const data = record(body?.data);
  if (body?.code !== 0 || !Array.isArray(data?.cars)) throw new Error('New Taipei Metro live board answered without cars');
  const next = record(data.next_departure) ?? {};
  return {
    updated: taipeiClock(new Date(String(data.updated_at))).minutes,
    cars: data.cars.flatMap(parseCar),
    departures: TERMINUS_DEPARTURES.flatMap(([key, from, route]) => {
      const minutes = clockMinutes(String(record(next[key])?.departure_time));
      return Number.isFinite(minutes) ? [{ from, route, minutes }] : [];
    }),
  };
}

function rideSeconds(run: DanhaiRun, at: number, to: number): number {
  const riding = run.seconds.slice(at, to).reduce((sum, seconds) => sum + seconds, 0);
  return riding + Math.max(0, to - at - 1) * STOP_SECONDS;
}

interface Arrival {
  run: DanhaiRun;
  seconds: number;
  sure: boolean;
}

function arrivals(board: DanhaiBoard, run: DanhaiRun, from: string, now: number): Arrival[] {
  const to = run.stations.indexOf(from);
  if (to < 0) return [];
  const cars = board.cars.filter((car) => car.route === run.route && car.inbound === run.inbound).flatMap((car) => {
    const at = run.stations.indexOf(car.station);
    if (at < 1 || at > to) return [];
    const standing = car.seconds === 0 && at < to ? STOP_SECONDS : 0;
    return [{ run, seconds: car.seconds + standing + rideSeconds(run, at, to), sure: car.onTrip }];
  });
  const waiting = board.departures
    .filter((d) => d.route === run.route && d.from === run.stations[0] && d.minutes >= now)
    .map((d) => ({ run, seconds: (d.minutes - now) * 60 + rideSeconds(run, 0, to), sure: to === 0 }));
  return [...cars, ...waiting];
}

export function danhaiNext(board: DanhaiBoard, from: string, leg: Leg, when: QuoteWhen): MetroDeparture | null {
  if (when.minutes < TRUSTED_MINUTES.from || when.minutes >= TRUSTED_MINUTES.until) return null;
  if (Math.abs(when.minutes - board.updated) > MAX_AGE_MINUTES) return null;
  const [next] = DANHAI_RUNS
    .filter((run) => run.inbound === leg.inbound && (leg.route === undefined || leg.route === run.route))
    .flatMap((run) => arrivals(board, run, from, when.minutes))
    .sort((a, b) => a.seconds - b.seconds);
  if (!next?.sure) return null;
  const inMinutes = Math.round(next.seconds / 60);
  return { time: hhmm(when.minutes + inMinutes), inMinutes, toward: TERMINUS_ZH[next.run.stations[next.run.stations.length - 1]] };
}

export async function fetchDanhaiBoard(deps: MetroDeps): Promise<DanhaiBoard> {
  return deps.memo('danhai:board', BOARD_TTL_MS, async () => {
    const headers = browserHeaders(BOARD_DATA, { Accept: 'application/json', Referer: LRT_BOARD_PAGES.danhai });
    return parseDanhaiBoard(await railJson(deps.fetchFn, BOARD_DATA, { method: 'POST', headers }, deps.signal));
  });
}
