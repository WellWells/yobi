import { errorText } from '../../shared/errorText';
import { DELAY_FRESH_MS, type TimetableGap, type TimetableOperator, type TimetableQuery, type TimetableWidget } from '../../shared/widgets/timetable';
import { directTrains, listDay, type DayTrains } from './dayList';
import { NotPublishedError, RailData } from './railData';
import type { Live, RailDataDeps } from './railData';
import type { Cached } from './railCache';
import { byPair, chartersAmong, pairKey, priceTra, type TraLoaders } from './railFares';
import { formatJourney, formatLeg, formatTraFares, officialLinks, placeLabel } from './railFormat';
import type { LegLive } from './railFormat';
import { planJourneys } from './router';
import { addDays, clockMinutes, dateArg, DAY_MINUTES, daysBetween, formatClock, formatQueryTime, isIsoDate, taipeiClock, timeArg } from './railTime';
import { nodeMode } from './railTypes';
import type { Leg, RailMode, RailNode, RailTrain, TimeIs, TripSort } from './railTypes';
import { isKnownStation, isResolved, resolvePlace, stationName } from './stations';
import { seatKey } from './tdxSources';
import type { SeatInfo, TraDelay } from './tdxSources';
import type { TraTrainLive } from './traWebSource';

export const PUBLISHED_DAYS: Readonly<Record<RailMode, number>> = { thsr: 28, tra: 60 };
const LIVE_AHEAD_MIN = 180;
const MAX_LIMIT = 8;
const WHOLE_DAY_MIN = 2 * DAY_MINUTES;

const THSR_WHOLE_LINE: readonly [RailNode, RailNode][] = [
  ['thsr:0990', 'thsr:1070'], ['thsr:1070', 'thsr:0990'],
  ['thsr:1000', 'thsr:1070'], ['thsr:1070', 'thsr:1000'],
];

function uniquePairs(pairs: readonly [RailNode, RailNode][]): [RailNode, RailNode][] {
  const seen = new Set<string>();
  return pairs.filter(([from, to]) => {
    const key = `${from}>${to}`;
    if (seen.has(key) || from === to) return false;
    seen.add(key);
    return true;
  });
}

const TRA_PAGE_AHEAD_MIN = 30;
const TRA_PAGE_MAX_TRAINS = 3;

const OVERNIGHT_REACH_MIN = 8 * 60;

function afterMidnight(trains: readonly RailTrain[], serviceDay: string): RailTrain[] {
  return trains.flatMap((train) => {
    const stops = train.stops
      .filter((stop) => stop.dep >= DAY_MINUTES)
      .map((stop) => ({ ...stop, arr: Math.max(0, stop.arr - DAY_MINUTES), dep: stop.dep - DAY_MINUTES }));
    return stops.length >= 2 ? [{ ...train, stops, serviceDay }] : [];
  });
}

function soldAlone(train: RailTrain): boolean {
  return !train.note?.includes('不單售車票');
}

export function pageDelay(page: TraTrainLive | null): TraDelay | null {
  if (!page?.position) return null;
  const late = /誤點\s*(\d+)\s*分/u.exec(page.position.status);
  if (!late && !/準點/u.test(page.position.status)) return null;
  return {
    minutes: late ? Number(late[1]) : 0,
    station: page.position.stations.join('–'),
    at: page.queriedAt.replace(/\//gu, '-'),
  };
}

export function mergeTrains(trains: readonly RailTrain[]): RailTrain[] {
  const byNo = new Map<string, RailTrain>();
  for (const train of trains) {
    const held = byNo.get(train.no);
    if (!held || train.stops.length > held.stops.length) byNo.set(train.no, train);
  }
  return [...byNo.values()];
}

export interface TripArgs {
  from: string;
  to: string;
  date?: string;
  time?: string;
  time_is?: TimeIs;
  sort?: TripSort;
  modes?: 'any' | RailMode;
  limit?: number;
}

export interface TrainArgs {
  train: string;
  date?: string;
  mode?: 'auto' | RailMode;
}

function liveNote(name: string, live: Live<unknown>, now: number): string | undefined {
  if (live.value !== undefined && live.at !== undefined && !live.unavailable) return `${name}: as of ${Math.round((now - live.at) / 60_000)} min ago`;
  if (live.value !== undefined && live.at !== undefined) return `${name}: from ${Math.round((now - live.at) / 60_000)} min ago (${live.unavailable})`;
  return live.unavailable ? `${name}: unavailable (${live.unavailable})` : undefined;
}

function addNote(notes: string[], note: string): void {
  if (!notes.includes(note)) notes.push(note);
}

function thsrNotOut(date: string): string {
  return `THSR has not published its timetable for ${date} yet (about ${PUBLISHED_DAYS.thsr} days ahead)`;
}

interface Reading {
  notes: string[];
  gaps: TimetableGap[];
  wholeLineOnly?: boolean;
}

async function noteStale<T>(name: string, read: Promise<Cached<T>>, { notes, gaps }: Pick<Reading, 'notes' | 'gaps'>, operator: TimetableOperator, what: 'old' | 'oldFares' = 'old'): Promise<Cached<T>> {
  const result = await read;
  if (result.stale) gaps.push({ o: operator, g: what, at: result.at });
  if (result.stale) addNote(notes, `${name}: a copy read at ${formatQueryTime(new Date(result.at))}; it could not be refreshed (${result.stale.error})`);
  return result;
}

function checkDate(date: string, today: string, modes: readonly RailMode[]): void {
  if (!isIsoDate(date)) throw new Error(`date must be YYYY-MM-DD, got "${date}"`);
  const ahead = daysBetween(today, date);
  if (ahead < 0) throw new Error(`${date} is in the past (today is ${today} in Taipei)`);
  if (modes.every((mode) => ahead > PUBLISHED_DAYS[mode])) {
    throw new NotPublishedError(`Timetables for ${date} are not published yet (THSR about ${PUBLISHED_DAYS.thsr} days ahead, TRA about ${PUBLISHED_DAYS.tra})`);
  }
}

function askedTraPair(from: readonly RailNode[], to: readonly RailNode[]): { from: RailNode; to: RailNode } | undefined {
  const start = from.find((node) => nodeMode(node) === 'tra');
  const end = to.find((node) => nodeMode(node) === 'tra');
  return start && end && start !== end ? { from: start, to: end } : undefined;
}

function thsrPairsOf(from: readonly RailNode[], to: readonly RailNode[]): [RailNode, RailNode][] {
  const ends = to.filter((n) => nodeMode(n) === 'thsr');
  return from.filter((n) => nodeMode(n) === 'thsr').flatMap((f) => ends.map((t): [RailNode, RailNode] => [f, t]));
}

function resolveOrThrow(text: string, modes: readonly RailMode[]): RailNode[] {
  const place = resolvePlace(String(text ?? ''), modes);
  if (isResolved(place)) return place.nodes;
  const close = place.suggestions.length > 0 ? ` Close names: ${place.suggestions.join(', ')}.` : '';
  throw new Error(`Unknown station "${place.query}".${close}`);
}

export function createRailService(deps: RailDataDeps) {
  const data = new RailData(deps);
  let sweptFor = '';

  function sweepOnNewDay(today: string): void {
    if (sweptFor === today) return;
    sweptFor = today;
    void data.sweep(today).catch(() => undefined);
  }

  async function previousDayTra(date: string, { notes, gaps }: Reading, signal?: AbortSignal): Promise<RailTrain[]> {
    const previous = addDays(date, -1);
    return data.traTimetable(previous, signal).then((r) => r.value, (err: unknown) => {
      gaps.push({ o: 'tra', g: 'partial' });
      addNote(notes, `TRA trains of ${previous} still running after midnight are not included: ${errorText(err)}`);
      return [];
    });
  }

  async function lastNightsTra(date: string, reading: Reading, signal?: AbortSignal): Promise<RailTrain[]> {
    return afterMidnight(await previousDayTra(date, reading, signal), addDays(date, -1)).filter(soldAlone);
  }

  async function dayTrains(date: string, modes: readonly RailMode[], thsrPairs: [RailNode, RailNode][], reading: Reading, signal?: AbortSignal): Promise<RailTrain[]> {
    const { notes, gaps } = reading;
    const trains: RailTrain[] = [];
    const today = taipeiClock(deps.now()).date;
    const ahead = daysBetween(today, date);
    const tasks: Promise<void>[] = [];
    if (modes.includes('tra') && ahead <= PUBLISHED_DAYS.tra) {
      tasks.push(noteStale(`TRA timetable for ${date}`, data.traTimetable(date, signal), reading, 'tra')
        .then((r) => { trains.push(...r.value); }, (err) => {
          gaps.push({ o: 'tra', g: err instanceof NotPublishedError ? 'far' : 'failed' });
          addNote(notes, `TRA timetable unavailable: ${errorText(err)}`);
        }));
    }
    if (modes.includes('thsr') && ahead <= PUBLISHED_DAYS.thsr) {
      tasks.push(noteStale(`THSR timetable for ${date}`, data.thsrTimetable(date, signal), reading, 'thsr').then((r) => { trains.push(...r.value); }, async (err) => {
        const pairs = uniquePairs([...thsrPairs, ...THSR_WHOLE_LINE]);
        const asked = new Set(thsrPairs.map(([from, to]) => `${from}>${to}`));
        const unread: string[] = [];
        let failures = 0;
        const fallback = await Promise.all(pairs.map(([from, to]) => noteStale(`THSR timetable for ${date}`, data.thsrWeb(from, to, date, signal), reading, 'thsr')
          .then((r) => r.value.trains, () => {
            failures += 1;
            if (asked.has(`${from}>${to}`)) unread.push(`${stationName(from)}→${stationName(to)}`);
            return [] as RailTrain[];
          })));
        const found = mergeTrains(fallback.flat());
        trains.push(...found);
        reading.wholeLineOnly = true;
        if (found.length === 0 && failures === 0) {
          gaps.push({ o: 'thsr', g: 'far' });
          addNote(notes, thsrNotOut(date));
          return;
        }
        if (found.length === 0) gaps.push({ o: 'thsr', g: 'failed' });
        else if (unread.length > 0) gaps.push({ o: 'thsr', g: 'partial' });
        if (found.length > 0 && unread.length > 0) addNote(notes, `THSR's search for ${unread.join(', ')} on ${date} could not be read: only trains running the whole line are listed, there are more`);
        addNote(notes, found.length > 0
          ? `THSR timetable from thsrc.com.tw: whole-line trains and the stations asked (TDX: ${errorText(err)})`
          : `THSR timetable unavailable: ${errorText(err)}`);
      }));
    } else if (modes.includes('thsr')) {
      gaps.push({ o: 'thsr', g: 'far' });
      addNote(notes, thsrNotOut(date));
    }
    await Promise.all(tasks);
    return trains;
  }

  async function legLives(legs: Leg[], date: string, nowMin: number, isToday: boolean, notes: string[], signal?: AbortSignal) {
    const lives = new Map<Leg, LegLive>(legs.map((leg) => [leg, {}]));
    const live: Record<string, string> = {};
    const now = deps.now().getTime();
    const thsrLegs = legs.filter((leg) => nodeMode(leg.from) === 'thsr');
    const searches = await byPair(thsrLegs, thsrFares(date, { notes, gaps: [] }, signal));
    for (const leg of thsrLegs) {
      const search = searches.get(pairKey(leg));
      const entry = lives.get(leg) as LegLive;
      if (search?.fares) entry.fares = search.fares;
      if (search?.discounts[leg.train.no]) entry.discounts = search.discounts[leg.train.no];
    }
    if (!isToday) return { lives, live };

    const setDelay = (leg: Leg, delay: TraDelay, delayReadAt: number): void => { Object.assign(lives.get(leg) as LegLive, { delay, delayReadAt }); };
    const isNews = (at: number): boolean => now - at <= DELAY_FRESH_MS;
    const traLegs = legs.filter((leg) => nodeMode(leg.from) === 'tra' && leg.dep <= nowMin + LIVE_AHEAD_MIN && leg.arr >= nowMin);
    if (traLegs.length > 0 && !data.hasTdxKey()) {
      const runOf = (leg: Leg) => ({ no: leg.train.no, day: leg.train.serviceDay ?? date });
      const runKey = (run: { no: string; day: string }) => `${run.day}|${run.no}`;
      const runs = new Map(traLegs.filter((leg) => leg.dep <= nowMin + TRA_PAGE_AHEAD_MIN).map((leg) => [runKey(runOf(leg)), runOf(leg)] as const));
      const running = [...runs.values()].slice(0, TRA_PAGE_MAX_TRAINS);
      const pages = new Map(await Promise.all(running.map(async (run) => {
        const page = await data.traTrainLive(run.no, run.day, signal).catch(() => null);
        return [runKey(run), page && isNews(page.at) ? page : null] as const;
      })));
      const labels = (read: boolean): string => running.filter((run) => (pages.get(runKey(run)) !== null) === read)
        .map((run) => (run.day === date ? run.no : `${run.no} (left on ${run.day})`)).join(', ');
      const [read, unread] = [labels(true), labels(false)];
      live.tra_delay = running.length > 0
        ? [
          ...(read ? [`from TRA's train-status page for ${read} (no TDX key; other trains not checked)`] : []),
          ...(unread ? [`unavailable for ${unread} (TRA's train-status page could not be read)`] : []),
        ].join('; ')
        : 'not checked: no train in these plans is running yet (no TDX key; TRA\'s train-status page reports running trains)';
      for (const leg of traLegs) {
        const page = pages.get(runKey(runOf(leg)));
        const delay = page && pageDelay(page.value);
        if (delay) setDelay(leg, delay, page.at);
      }
    } else if (traLegs.length > 0) {
      const delays = await data.traDelays(signal);
      const { at = now } = delays;
      const tooOld = { unavailable: [`last read ${Math.round((now - at) / 60_000)} min ago, too old to give`, delays.unavailable].filter(Boolean).join('; ') };
      const note = liveNote('tra_delay', isNews(at) ? delays : tooOld, now);
      if (note) live.tra_delay = note;
      for (const leg of isNews(at) ? traLegs : []) {
        const delay: TraDelay | undefined = delays.value?.get(leg.train.no);
        if (delay) setDelay(leg, delay, at);
      }
    }
    const boarding = [...new Set(thsrLegs.filter((leg) => leg.dep >= nowMin).map((leg) => leg.from))].slice(0, 2);
    for (const station of boarding) {
      const seats = await data.thsrSeats(station, signal);
      const note = liveNote(`thsr_seats_${stationName(station)}`, seats, now);
      if (note) live[`thsr_seats_${stationName(station)}`] = note;
      for (const leg of thsrLegs.filter((l) => l.from === station)) {
        const info: SeatInfo | undefined = seats.value?.get(seatKey(leg.train.no, leg.to));
        if (info) (lives.get(leg) as LegLive).seats = info;
      }
    }
    return { lives, live };
  }

  async function alertsFor(modes: readonly RailMode[], signal?: AbortSignal): Promise<string[]> {
    const alerts = await data.alerts(signal);
    if (!alerts.value) return [];
    return [...(modes.includes('thsr') ? alerts.value.thsr : []), ...(modes.includes('tra') ? alerts.value.tra : [])];
  }

  function traLoaders(date: string, reading: Pick<Reading, 'notes' | 'gaps'>, signal?: AbortSignal): TraLoaders {
    return {
      fares: (f, t) => noteStale('TRA fares', data.traFares(f, t, date, signal), reading, 'tra', 'oldFares'),
      offers: (f, t, unreserved) => noteStale('TRA train fares and discounts', data.traTrainOffers(f, t, date, unreserved, signal), reading, 'tra', 'oldFares'),
    };
  }

  function thsrFares(date: string, reading: Pick<Reading, 'notes' | 'gaps'>, signal?: AbortSignal) {
    return (f: RailNode, t: RailNode) => noteStale('THSR fares', data.thsrWeb(f, t, date, signal), reading, 'thsr', 'oldFares');
  }

  async function trainsOnSale(date: string, modes: readonly RailMode[], from: readonly RailNode[], to: readonly RailNode[], reading: Reading, signal?: AbortSignal): Promise<RailTrain[]> {
    const trains = (await dayTrains(date, modes, thsrPairsOf(from, to), reading, signal)).filter(soldAlone);
    const charters = await chartersAmong(directTrains(trains, from, to), traLoaders(date, { notes: [], gaps: [] }, signal).offers);
    return trains.filter((train) => !charters.has(train));
  }

  async function listOf(day: Pick<DayTrains, 'trains' | 'from' | 'to' | 'date' | 'opensAt' | 'timeIs' | 'lives' | 'plans'> & { modes: readonly RailMode[]; reading: Reading; lastNightIn?: boolean }, signal?: AbortSignal): Promise<TimetableWidget | null> {
    const { modes, reading: { gaps, wholeLineOnly }, lastNightIn, ...rest } = day;
    const clock = taipeiClock(deps.now());
    const stillRunning = day.date !== clock.date || clock.minutes < OVERNIGHT_REACH_MIN;
    const lastNight = modes.includes('tra') && !lastNightIn ? await lastNightsTra(day.date, { notes: [], gaps: stillRunning ? gaps : [] }, signal) : [];
    const fares = { notes: [], gaps };
    return listDay({
      ...rest, gaps, mode: modes.length === 1 ? modes[0] : 'any', wholeLineOnly: wholeLineOnly === true, readAt: deps.now().getTime(),
      trains: [...lastNight, ...day.trains],
    }, { tra: traLoaders(day.date, fares, signal), thsr: thsrFares(day.date, fares, signal) });
  }

  async function dayList(query: TimetableQuery, signal?: AbortSignal): Promise<TimetableWidget | null> {
    const clock = taipeiClock(deps.now());
    sweepOnNewDay(clock.date);
    const from = query.from as RailNode[];
    const to = query.to as RailNode[];
    if (![...from, ...to].every(isKnownStation)) throw new Error('Unknown station');
    const modes: RailMode[] = query.m === 'thsr' || query.m === 'tra' ? [query.m] : ['thsr', 'tra'];
    checkDate(query.d, clock.date, modes);
    const reading: Reading = { notes: [], gaps: [] };
    const trains = await trainsOnSale(query.d, modes, from, to, reading, signal);
    const list = trains.length === 0 ? null : await listOf({ trains, from, to, date: query.d, modes, reading, timeIs: 'depart', ...(query.d === clock.date ? { opensAt: clock.minutes } : {}) }, signal);
    if (list) return list;
    const missing = reading.gaps.filter((gap) => gap.g !== 'old');
    const why = `Not every timetable could be read for ${query.d}. ${reading.notes.join('; ')}`;
    if (missing.length > 0 && missing.every((gap) => gap.g === 'far')) throw new NotPublishedError(why);
    if (missing.length > 0 || trains.length === 0) throw new Error(why);
    return null;
  }

  const planTrip = async (args: TripArgs, signal?: AbortSignal): Promise<Record<string, unknown>> => (await planWithList(args, signal)).answer;

  async function planWithList(args: TripArgs, signal?: AbortSignal): Promise<{ answer: Record<string, unknown>; list: TimetableWidget | null }> {
    const now = deps.now();
    const clock = taipeiClock(now);
    sweepOnNewDay(clock.date);
    const modes: RailMode[] = args.modes === 'thsr' || args.modes === 'tra' ? [args.modes] : ['thsr', 'tra'];
    const from = resolveOrThrow(args.from, modes);
    const to = resolveOrThrow(args.to, modes);
    let date = dateArg(args.date, clock.date);
    checkDate(date, clock.date, modes);
    const timeIs: TimeIs = args.time_is === 'arrive' ? 'arrive' : 'depart';
    const sort: TripSort = args.sort === 'shortest' || args.sort === 'earliest_departure' ? args.sort : 'earliest_arrival';
    const limit = Math.min(MAX_LIMIT, Math.max(1, Math.round(Number(args.limit) || 5)));
    const asked = timeArg(args.time);
    let time = asked ? clockMinutes(asked) : date === clock.date ? clock.minutes : timeIs === 'arrive' ? 24 * 60 : 0;
    if (!Number.isFinite(time) || time > DAY_MINUTES) throw new Error(`time must be HH:MM, got "${asked}"`);

    const notes: string[] = [];
    let reading: Reading = { notes, gaps: [] };
    let trains = await trainsOnSale(date, modes, from, to, reading, signal);
    let lastNightIn = modes.includes('tra') && time < OVERNIGHT_REACH_MIN;
    if (lastNightIn) {
      trains = [...await lastNightsTra(date, reading, signal), ...trains];
    }
    if (trains.length === 0) throw new Error(`No timetable could be read for ${date}. ${notes.join('; ')}`);
    let journeys = asked || date === clock.date ? planJourneys(trains, { from, to, time, timeIs, sort, limit }) : [];
    if (journeys.length === 0) journeys = planJourneys(trains, { from, to, time, timeIs, sort, limit, window: WHOLE_DAY_MIN });
    if (journeys.length === 0 && timeIs === 'depart') {
      const next = addDays(date, 1);
      const nextReading: Reading = { notes, gaps: [] };
      const nextTrains = await trainsOnSale(next, modes, from, to, nextReading, signal).catch(() => [] as RailTrain[]);
      const nextJourneys = planJourneys(nextTrains, { from, to, time: 0, timeIs, sort, limit, window: WHOLE_DAY_MIN });
      if (nextJourneys.length > 0) {
        addNote(notes, `No more trains on ${date} after ${formatClock(time)}; showing ${next}`);
        date = next;
        time = 0;
        trains = nextTrains;
        reading = nextReading;
        lastNightIn = false;
        journeys = nextJourneys;
      }
    }
    const isToday = date === clock.date;
    const [{ lives, live }, tra] = await Promise.all([
      legLives(journeys.flatMap((j) => j.legs), date, clock.minutes, isToday, notes, signal),
      priceTra(journeys, traLoaders(date, { notes, gaps: [] }, signal), askedTraPair(from, to)),
    ]);
    for (const [leg, fare] of tra.legs) (lives.get(leg) as LegLive).traFare = fare;
    const [alerts, list] = await Promise.all([
      isToday ? alertsFor(modes, signal) : [],
      listOf({ trains, from, to, date, modes, reading, lastNightIn, timeIs, lives, plans: journeys, ...(asked || isToday ? { opensAt: time } : {}) }, signal),
    ]);
    const answer = {
      query_time: formatQueryTime(now),
      date,
      from: placeLabel(from),
      to: placeLabel(to),
      [timeIs === 'arrive' ? 'arrive_by' : 'depart_after']: formatClock(time),
      sort,
      journeys: journeys.map((j) => formatJourney(j, (leg) => lives.get(leg) ?? {}, tra.tickets.get(j))),
      ...(tra.tables.length > 0 ? { tra_fares: tra.tables.map(formatTraFares) } : {}),
      ...(journeys.length === 0 ? { no_journey: `No train connects these stations on ${date} ${timeIs === 'arrive' ? 'by' : 'after'} ${formatClock(time)}${timeIs === 'arrive' ? '' : ', or on the next day'} (at most one change).` } : {}),
      ...(Object.keys(live).length > 0 ? { live } : {}),
      ...(alerts.length > 0 ? { alerts } : {}),
      ...(notes.length > 0 ? { notes } : {}),
      official_links: officialLinks(modes, { traFares: tra.tickets.size > 0 || tra.legs.size > 0 || tra.tables.length > 0 }),
    };
    return { answer, list };
  }

  async function trainInfo(args: TrainArgs, signal?: AbortSignal): Promise<Record<string, unknown>> {
    const now = deps.now();
    const clock = taipeiClock(now);
    sweepOnNewDay(clock.date);
    const raw = String(args.train ?? '').replace(/[次號号車车\s]/gu, '');
    if (!/^\d{1,4}$/u.test(raw)) throw new Error(`train must be a train number such as 1006 or 0803, got "${args.train}"`);
    const modes: RailMode[] = args.mode === 'thsr' || args.mode === 'tra' ? [args.mode] : ['thsr', 'tra'];
    const date = dateArg(args.date, clock.date);
    checkDate(date, clock.date, modes);
    const notes: string[] = [];
    const reading: Reading = { notes, gaps: [] };
    const trains = await dayTrains(date, modes, [], reading, signal);
    const wanted = (train: RailTrain) => (train.mode === 'thsr' ? train.no === raw.padStart(4, '0') : train.no === raw.replace(/^0+(?=\d)/u, ''));
    const isToday = date === clock.date;
    const previousDay = isToday && modes.includes('tra') && clock.minutes < OVERNIGHT_REACH_MIN
      ? (await previousDayTra(date, reading, signal)).filter((train) => wanted(train) && (train.stops.at(-1)?.arr ?? 0) > DAY_MINUTES + clock.minutes)
      : [];
    const found = [...previousDay.map((train) => ({ train, day: addDays(date, -1) })), ...trains.filter(wanted).map((train) => ({ train, day: date }))];
    if (found.length === 0) {
      throw new Error(`No train ${raw} on ${date}${notes.length > 0 ? ` (${notes.join('; ')})` : ''}`);
    }
    if (previousDay.length > 0) notes.push(`A train with service_day left on ${addDays(date, -1)} and is still running; its times marked (+1) are on ${date}`);
    const results = await Promise.all(found.map(async ({ train, day }) => {
      const whole = {
        ...formatLeg({ train, from: train.stops[0].node, to: train.stops.at(-1)?.node as RailNode, dep: train.stops[0].dep, arr: train.stops.at(-1)?.arr ?? 0 }),
        ...(day !== date ? { service_day: day } : {}),
      };
      const stops = train.stops.map((s) => ({ station: stationName(s.node), arrive: formatClock(s.arr), depart: formatClock(s.dep) }));
      if (!isToday || train.mode !== 'tra') return { ...whole, stops };
      const page = await data.traTrainLive(train.no, day, signal).catch((err: unknown) => ({ error: errorText(err) }));
      if ('error' in page) return { ...whole, stops, live: `unavailable from TRA's site (${page.error})` };
      const position = page.value?.position;
      return {
        ...whole,
        stops,
        live: position
          ? { at_or_between: position.stations, status: position.status, reported_by_tra_at: page.value?.queriedAt ?? '' }
          : 'TRA reports no position now (not running yet, or already arrived)',
      };
    }));
    const alerts = isToday ? await alertsFor(modes, signal) : [];
    return {
      query_time: formatQueryTime(now),
      date,
      trains: results,
      ...(alerts.length > 0 ? { alerts } : {}),
      ...(notes.length > 0 ? { notes } : {}),
      official_links: officialLinks(found.map((f) => f.train.mode), { train: true }),
    };
  }

  return { planTrip, planWithList, dayList, trainInfo, data };
}

export type RailService = ReturnType<typeof createRailService>;
