import { METRO_DAY_END } from '../../shared/widgets/metro';
import { cookieHeader } from '../rail/traWebSource';
import { browserHeaders, railFetch, railText } from '../rail/railHttp';
import type { FetchFn } from '../rail/railHttp';
import { addDays, clockMinutes, DAY_MINUTES } from '../rail/railTime';
import type { LegQuote, MetroDeparture, MetroDeps, MetroServiceDay, MetroStation, NetworkSource, QuoteWhen, StatusSource, TicketPrice } from './metroTypes';
import { stationNode } from './metroTypes';
import { askTrtc } from './trtcApi';
import { TRTC_PROMOTE_NOTE, TRTC_TICKET_KINDS, parseAbnormal, parseFareList, parseMenuline, parseRoutePath, parseRoutePlan } from './trtcParse';
import type { TrtcFare, TrtcMenuStation, TrtcRoutePlan } from './trtcParse';
import { trtcServiceDay, trtcStationPage } from './trtcTimetable';

export const TRTC_ROUTE_PLAN_PAGE = 'https://web.metro.taipei/pages2026/WebRoutePlan';
export const TRTC_STATUS_PAGE = 'https://web.metro.taipei/pages2026/WebAbnormal';

const DAY_MS = 86_400_000;
const PLAN_TTL_MS = 30_000;
const STATUS_TTL_MS = 60_000;
const MAX_DEPARTURES = 3;
const SMALL_HOURS = METRO_DAY_END - DAY_MINUTES;

export function trtcFarePage(fromSid: string, toSid: string): string {
  return `https://web.metro.taipei/pages/tw/ticketroutetime/${fromSid}/${toSid}`;
}

export async function fetchTrtcMenuline(fetchFn: FetchFn, signal?: AbortSignal): Promise<TrtcMenuStation[]> {
  const [tw, en] = await Promise.all(['tw', 'en'].map((Lang) => askTrtc(fetchFn, 'menuline', { LineID: '0', Lang }, signal)));
  return parseMenuline(tw, en);
}

export async function fetchTrtcFares(fetchFn: FetchFn, fromSid: string, signal?: AbortSignal): Promise<Map<string, TrtcFare>> {
  return parseFareList(await askTrtc(fetchFn, 'ticketroutetimesinglestationinfo', { StartSID: fromSid, Lang: 'tw' }, signal));
}

export async function fetchTrtcPath(fetchFn: FetchFn, fromSid: string, toSid: string, signal?: AbortSignal): Promise<{ minutes?: number; route?: string } | null> {
  return parseRoutePath(await askTrtc(fetchFn, 'routetimepathinfo', { StartSID: fromSid, EndSID: toSid, Lang: 'tw' }, signal));
}

function planBody(fromCode: string, toCode: string): string {
  return new URLSearchParams({ __VIEWSTATE: '', __EVENTTARGET: 'query', __EVENTARGUMENT: `${fromCode}-${toCode}` }).toString();
}

async function postPlan(fetchFn: FetchFn, body: string, cookie: string, signal?: AbortSignal): Promise<TrtcRoutePlan | null> {
  const headers = browserHeaders(TRTC_ROUTE_PLAN_PAGE, {
    'Content-Type': 'application/x-www-form-urlencoded',
    Referer: TRTC_ROUTE_PLAN_PAGE,
    ...(cookie ? { Cookie: cookie } : {}),
  });
  const res = await railFetch(fetchFn, TRTC_ROUTE_PLAN_PAGE, { method: 'POST', headers, body }, signal);
  return res.ok ? parseRoutePlan(await res.text()) : null;
}

export async function fetchTrtcRoutePlan(fetchFn: FetchFn, fromCode: string, toCode: string, signal?: AbortSignal): Promise<TrtcRoutePlan> {
  const body = planBody(fromCode, toCode);
  const first = await postPlan(fetchFn, body, '', signal);
  if (first) return first;
  const page = await railFetch(fetchFn, TRTC_ROUTE_PLAN_PAGE, { headers: browserHeaders(TRTC_ROUTE_PLAN_PAGE) }, signal);
  await page.text();
  const again = await postPlan(fetchFn, body, cookieHeader(page), signal);
  if (!again) throw new Error(`Taipei Metro route planner gave no answer for ${fromCode}-${toCode}`);
  return again;
}

function clock(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

function after(text: string, floor: number): number {
  const minutes = clockMinutes(text);
  return minutes < floor ? minutes + DAY_MINUTES : minutes;
}

function departureOf(plan: TrtcRoutePlan, when: QuoteWhen): MetroDeparture | null {
  if (!plan.departure) return null;
  const dep = after(plan.departure, when.minutes - DAY_MINUTES / 2);
  return {
    time: clock(dep),
    ...(plan.arrive ? { arrive: clock(after(plan.arrive, dep)) } : {}),
    ...(plan.toward ? { toward: plan.toward } : {}),
  };
}

interface Listed {
  day: MetroServiceDay;
  next: MetroDeparture[];
  tonight?: string;
  guess: boolean;
}

async function listedAt(from: MetroStation, to: MetroStation, when: QuoteWhen, deps: MetroDeps): Promise<Listed | null> {
  const day = await trtcServiceDay(from, to, when.date, deps);
  if (!day) return null;
  const before = when.minutes < SMALL_HOURS ? await trtcServiceDay(from, to, addDays(when.date, -1), deps).catch(() => null) : null;
  const night = (before?.trains ?? []).map((train) => ({ ...train, minute: train.minute - DAY_MINUTES })).filter(({ minute }) => minute >= when.minutes);
  const last = night.at(-1);
  return {
    day,
    next: [...night, ...day.trains.filter(({ minute }) => minute >= when.minutes)].slice(0, MAX_DEPARTURES)
      .map(({ minute, type }) => ({ time: clock(minute), ...(type ? { toward: type.replace(/^往/u, '') } : {}) })),
    ...(last ? { tonight: clock(last.minute) } : {}),
    guess: Boolean(day.guess || (last && before?.guess)),
  };
}

function directWay({ line, trains }: MetroServiceDay, suggested: string | undefined): string | undefined {
  if (!line || (suggested?.includes(line) && !suggested.includes('=>'))) return undefined;
  return `搭乘${line}（${[...new Set(trains.flatMap(({ type }) => type ?? []))].join('／')}），不用轉車`;
}

function ticketsOf(elderly: number | undefined, child: number | undefined): TicketPrice[] {
  const out: TicketPrice[] = [];
  if (elderly !== undefined) out.push({ kind: TRTC_TICKET_KINDS.elderly, ntd: elderly });
  if (child !== undefined) out.push({ kind: TRTC_TICKET_KINDS.child, ntd: child });
  return out;
}

function settled<T>(result: PromiseSettledResult<T>): T | undefined {
  return result.status === 'fulfilled' ? result.value : undefined;
}

function reason(result: PromiseSettledResult<unknown>): string {
  return result.status === 'rejected' ? (result.reason instanceof Error ? result.reason.message : String(result.reason)) : 'no answer';
}

function sidOf(station: MetroStation): string {
  if (station.network !== 'trtc' || !station.ref) throw new Error(`${station.zh} is not a Taipei Metro station`);
  return station.ref;
}

async function quote(from: MetroStation, to: MetroStation, when: QuoteWhen, deps: MetroDeps): Promise<LegQuote> {
  const fromSid = sidOf(from);
  const toSid = sidOf(to);
  if (fromSid === toSid) throw new Error(`${from.zh} to ${to.zh} is the same Taipei Metro station`);
  const { fetchFn, memo, signal } = deps;
  const [fares, path, timetable] = await Promise.allSettled([
    memo(`trtc-fares-${fromSid}`, DAY_MS, () => fetchTrtcFares(fetchFn, fromSid, signal)),
    memo(`trtc-path-${fromSid}-${toSid}`, DAY_MS, () => fetchTrtcPath(fetchFn, fromSid, toSid, signal)),
    listedAt(from, to, when, deps),
  ]);
  const priced = settled(fares)?.get(toSid);
  const listed = settled(timetable) ?? undefined;
  const [plan] = listed && priced ? [] : await Promise.allSettled([
    memo(`trtc-plan-${from.codes[0]}-${to.codes[0]}-${when.isNow ? when.minutes : 'day'}`, PLAN_TTL_MS, () => fetchTrtcRoutePlan(fetchFn, from.codes[0], to.codes[0], signal)),
  ]);
  const planned = plan && settled(plan);
  const answer = planned && from.codes.includes(planned.fromCode) && to.codes.includes(planned.toCode) ? planned : undefined;
  const fare = priced?.fare ?? answer?.fare;
  if (fare === undefined && !listed) throw new Error(`Taipei Metro gave no fare from ${from.zh} to ${to.zh}: ${reason(fares)}`);
  const tickets = priced ? ticketsOf(priced.elderly, priced.child) : ticketsOf(answer?.elderly, answer?.child);
  const suggested = settled(path)?.route;
  const direct = listed ? directWay(listed.day, suggested) : undefined;
  const route = direct ?? suggested;
  const minutes = priced?.minutes ?? settled(path)?.minutes ?? answer?.minutes;
  const nextPlanned = !listed && answer && when.isNow ? departureOf(answer, when) : null;
  const departures = listed?.next ?? (nextPlanned ? [nextPlanned] : []);
  const notes: string[] = [];
  if (priced?.promote) notes.push(TRTC_PROMOTE_NOTE);
  if (direct) {
    notes.push(suggested
      ? 'The route and the trains here are the way without a change. quickest_way is another one, with its own ride time: the direct trains may take longer, and how much is not known. Keep the two apart.'
      : 'The route and the trains here are the way without a change. How Taipei Metro\'s quickest way goes could not be read just now: quickest_way has its ride time, and the direct trains may take longer. Do not give that time as theirs.');
  }
  if (fare === undefined) notes.push('Taipei Metro did not give the fare just now: say so.');
  if (!listed && !answer) {
    notes.push(`${when.isNow ? 'Next train and first/last train' : 'First/last train'} unavailable: Taipei Metro's route planner did not answer (${plan ? reason(plan) : 'not asked'}); it gives them only while trains run. Say so and give the station's page: never from memory.`);
  }
  if (!listed && !when.isNow) notes.push(`Taipei Metro gives next trains only for now.${answer ? ' The first and last train are today\'s, not of the day asked about: say so.' : ''}`);
  if (listed?.tonight) notes.push(`The evening before's trains still run: the last one tonight is ${listed.tonight}.`);
  if (listed?.guess) notes.push('Which timetable Taipei Metro runs that day is not certain: for a national holiday it says so shortly before. Read as the one its headings name for such a day.');
  const [firstListed, lastListed] = [listed?.day.trains[0], listed?.day.trains.at(-1)];
  const first = firstListed ? clock(firstListed.minute) : answer?.firstTrain;
  const last = lastListed ? clock(lastListed.minute) : answer?.lastTrain;
  return {
    network: 'trtc',
    from: stationNode(from),
    to: stationNode(to),
    ...(fare !== undefined ? { fare } : {}),
    ...(tickets.length > 0 ? { tickets } : {}),
    ...(minutes !== undefined ? { minutes } : {}),
    ...(route ? { route } : {}),
    ...(direct ? { quickest: suggested ? { route: suggested } : {} } : {}),
    ...(departures.length > 0 ? { departures } : {}),
    ...(first ? { firstTrain: first } : {}),
    ...(last ? { lastTrain: first ? clock(after(last, clockMinutes(first))) : last } : {}),
    ...(notes.length > 0 ? { notes } : {}),
    sources: [
      trtcFarePage(fromSid, toSid),
      ...(answer ? [TRTC_ROUTE_PLAN_PAGE] : []),
      ...(listed ? [trtcStationPage(from.codes[0], 'timetable')] : answer ? [] : [trtcStationPage(from.codes[0], 'firstLast')]),
    ],
  };
}

export const trtcSource: NetworkSource = { network: 'trtc', quote, serviceDay: trtcServiceDay };

export const trtcStatus: StatusSource = {
  operator: 'trtc',
  status: (deps) => deps.memo('trtc-status', STATUS_TTL_MS, async () => {
    const html = await railText(deps.fetchFn, TRTC_STATUS_PAGE, { headers: browserHeaders(TRTC_STATUS_PAGE) }, deps.signal);
    return parseAbnormal(html, TRTC_STATUS_PAGE);
  }),
};
