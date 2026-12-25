import { NotPublishedError } from '../rail/railData';
import { browserHeaders, railText } from '../rail/railHttp';
import { DAY_MINUTES, addDays, isIsoDate } from '../rail/railTime';
import { stationNode } from './metroTypes';
import type { LegQuote, MetroDeparture, MetroDeps, MetroStation, NetworkSource, QuoteWhen, StatusSource } from './metroTypes';
import { parseTymcSearch, parseTymcStatus } from './tymcParse';
import type { TymcRow, TymcSearchPage } from './tymcParse';

export const TYMC_SEARCH_URL = 'https://www.tymetro.com.tw/tymetro-new/tw/_pages/travel-guide/timetable-search.php';
export const TYMC_HOME_URL = 'https://www.tymetro.com.tw/tymetro-new/tw/index.php';

const SEARCH_TTL_MS = 6 * 60 * 60_000;
const STATUS_TTL_MS = 60_000;
const MAX_DEPARTURES = 5;
const SMALL_HOURS = 4 * 60;

export function tymcSearchBody(fromRef: string, toRef: string, date: string): URLSearchParams {
  return new URLSearchParams({ start_station: fromRef, end_station: toRef, godate: date, 'advanced-status': 'visible' });
}

export async function fetchTymcSearch(fromRef: string, toRef: string, date: string, deps: MetroDeps): Promise<TymcSearchPage> {
  return deps.memo(`tymc-${fromRef}-${toRef}-${date}`, SEARCH_TTL_MS, async () => {
    const html = await railText(deps.fetchFn, TYMC_SEARCH_URL, {
      method: 'POST',
      headers: browserHeaders(TYMC_SEARCH_URL, {
        'Content-Type': 'application/x-www-form-urlencoded',
        Referer: TYMC_SEARCH_URL,
      }),
      body: tymcSearchBody(fromRef, toRef, date).toString(),
    }, deps.signal);
    return parseTymcSearch(html);
  });
}

function departureOf(row: TymcRow, shift: number): MetroDeparture {
  return { time: serviceClock(row.depart - shift), arrive: serviceClock(row.arrive - shift), type: row.type };
}

function mostCommonMinutes(rows: readonly TymcRow[]): number | undefined {
  const counts = new Map<number, number>();
  for (const row of rows) counts.set(row.minutes, (counts.get(row.minutes) ?? 0) + 1);
  let best: number | undefined;
  for (const [minutes, count] of counts) {
    if (best === undefined || count > (counts.get(best) ?? 0)) best = minutes;
  }
  return best;
}

function serviceClock(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

function timetableNotes(page: TymcSearchPage, date: string): string[] {
  if (page.date !== date) return [`TYMC's timetable search would not answer for ${date} (it answered for ${page.date ?? 'no date'}); no trains are given.`];
  if (page.rows.length > 0) return [];
  if (page.horizon && date > page.horizon) {
    const ahead = page.checkDaysAhead ? ` TYMC asks riders to check again ${page.checkDaysAhead} days before travel.` : '';
    return [`TYMC has published its timetable up to ${page.horizon}; trains for ${date} are not out yet.${ahead}`];
  }
  return [`TYMC's timetable search listed no trains between these stations on ${date}.`];
}

export function tymcQuote(page: TymcSearchPage, previous: TymcSearchPage | null, from: MetroStation, to: MetroStation, when: QuoteWhen): LegQuote {
  const full = page.fares.find((ticket) => ticket.kind === '全票');
  const tickets = page.fares.filter((ticket) => ticket !== full);
  const notes = timetableNotes(page, when.date);
  const rows = page.date === when.date ? page.rows : [];
  const leftovers = previous && previous.date === addDays(when.date, -1)
    ? previous.rows.filter((row) => row.depart >= when.minutes + DAY_MINUTES)
    : [];
  const departures = [
    ...leftovers.map((row) => departureOf(row, DAY_MINUTES)),
    ...rows.filter((row) => row.depart >= when.minutes).map((row) => departureOf(row, 0)),
  ].slice(0, MAX_DEPARTURES);
  const next = leftovers[0] ?? rows.find((row) => row.depart >= when.minutes);
  const minutes = next?.minutes ?? mostCommonMinutes(rows);
  return {
    network: 'tymc',
    from: stationNode(from),
    to: stationNode(to),
    ...(full ? { fare: full.ntd } : {}),
    ...(tickets.length > 0 ? { tickets } : {}),
    ...(minutes === undefined ? {} : { minutes }),
    ...(departures.length > 0 ? { departures } : {}),
    ...(rows.length > 0 ? { firstTrain: serviceClock(rows[0].depart), lastTrain: serviceClock(rows[rows.length - 1].depart) } : {}),
    ...(notes.length > 0 ? { notes } : {}),
    sources: [TYMC_SEARCH_URL],
  };
}

function checkStation(station: MetroStation): string {
  if (station.network !== 'tymc' || !station.ref) throw new Error(`${station.codes[0]} is not a TYMC station`);
  return station.ref;
}

export const tymcSource: NetworkSource = {
  network: 'tymc',
  async quote(from, to, when, deps) {
    const fromRef = checkStation(from);
    const toRef = checkStation(to);
    if (fromRef === toRef) throw new Error('A TYMC quote needs two different stations');
    if (!isIsoDate(when.date)) throw new Error(`Not a date: ${when.date}`);
    const [page, previous] = await Promise.all([
      fetchTymcSearch(fromRef, toRef, when.date, deps),
      when.minutes < SMALL_HOURS
        ? fetchTymcSearch(fromRef, toRef, addDays(when.date, -1), deps).catch(() => null)
        : Promise.resolve(null),
    ]);
    return tymcQuote(page, previous, from, to, when);
  },
  async serviceDay(from, to, date, deps) {
    const page = await fetchTymcSearch(checkStation(from), checkStation(to), date, deps);
    const { rows, horizon } = page;
    if (page.date === date && rows.length === 0 && horizon !== null && date > horizon) throw new NotPublishedError(timetableNotes(page, date)[0]);
    if (page.date !== date || (rows.length === 0 && horizon === null)) throw new Error(timetableNotes(page, date)[0]);
    return { trains: page.rows.map((row) => ({ minute: row.depart, arrive: row.arrive, type: row.type })) };
  },
};

export const tymcStatus: StatusSource = {
  operator: 'tymc',
  async status(deps) {
    const status = await deps.memo('tymc-status', STATUS_TTL_MS, async () => {
      const html = await railText(deps.fetchFn, TYMC_HOME_URL, { headers: browserHeaders(TYMC_HOME_URL) }, deps.signal);
      return parseTymcStatus(html);
    });
    return [{ operator: 'tymc', line: '機場捷運', normal: status.normal, text: status.text, source: TYMC_HOME_URL }];
  },
};
