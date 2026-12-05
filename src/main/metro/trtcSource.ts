import { cookieHeader } from '../rail/traWebSource';
import { browserHeaders, railFetch, railJson, railText } from '../rail/railHttp';
import type { FetchFn } from '../rail/railHttp';
import { clockMinutes, DAY_MINUTES } from '../rail/railTime';
import type { LegQuote, MetroDeparture, MetroDeps, MetroStation, NetworkSource, QuoteWhen, StatusSource, TicketPrice } from './metroTypes';
import { stationNode } from './metroTypes';
import { TRTC_PROMOTE_NOTE, TRTC_TICKET_KINDS, parseAbnormal, parseFareList, parseMenuline, parseRoutePath, parseRoutePlan } from './trtcParse';
import type { TrtcFare, TrtcMenuStation, TrtcRoutePlan } from './trtcParse';

const API = 'https://web.metro.taipei/apis/metrostationapi/';
export const TRTC_ROUTE_PLAN_PAGE = 'https://web.metro.taipei/pages2026/WebRoutePlan';
export const TRTC_STATUS_PAGE = 'https://web.metro.taipei/pages2026/WebAbnormal';

const DAY_MS = 86_400_000;
const PLAN_TTL_MS = 30_000;
const STATUS_TTL_MS = 60_000;

export function trtcFarePage(fromSid: string, toSid: string): string {
  return `https://web.metro.taipei/pages/tw/ticketroutetime/${fromSid}/${toSid}`;
}

async function postApi(fetchFn: FetchFn, name: string, body: Record<string, string>, signal?: AbortSignal): Promise<unknown> {
  const url = `${API}${name}`;
  return railJson(fetchFn, url, {
    method: 'POST',
    headers: browserHeaders(url, { 'Content-Type': 'application/json', Accept: 'application/json' }),
    body: JSON.stringify(body),
  }, signal);
}

export async function fetchTrtcMenuline(fetchFn: FetchFn, signal?: AbortSignal): Promise<TrtcMenuStation[]> {
  const [tw, en] = await Promise.all(['tw', 'en'].map((Lang) => postApi(fetchFn, 'menuline', { LineID: '0', Lang }, signal)));
  return parseMenuline(tw, en);
}

export async function fetchTrtcFares(fetchFn: FetchFn, fromSid: string, signal?: AbortSignal): Promise<Map<string, TrtcFare>> {
  return parseFareList(await postApi(fetchFn, 'ticketroutetimesinglestationinfo', { StartSID: fromSid, Lang: 'tw' }, signal));
}

export async function fetchTrtcPath(fetchFn: FetchFn, fromSid: string, toSid: string, signal?: AbortSignal): Promise<{ minutes?: number; route?: string } | null> {
  return parseRoutePath(await postApi(fetchFn, 'routetimepathinfo', { StartSID: fromSid, EndSID: toSid, Lang: 'tw' }, signal));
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
  const [fares, path, plan] = await Promise.allSettled([
    memo(`trtc-fares-${fromSid}`, DAY_MS, () => fetchTrtcFares(fetchFn, fromSid, signal)),
    memo(`trtc-path-${fromSid}-${toSid}`, DAY_MS, () => fetchTrtcPath(fetchFn, fromSid, toSid, signal)),
    memo(`trtc-plan-${from.codes[0]}-${to.codes[0]}`, PLAN_TTL_MS, () => fetchTrtcRoutePlan(fetchFn, from.codes[0], to.codes[0], signal)),
  ]);
  const listed = settled(fares)?.get(toSid);
  const planned = settled(plan) ?? undefined;
  const answer = planned && from.codes.includes(planned.fromCode) && to.codes.includes(planned.toCode) ? planned : undefined;
  const fare = listed?.fare ?? answer?.fare;
  if (fare === undefined) throw new Error(`Taipei Metro gave no fare from ${from.zh} to ${to.zh}: ${reason(fares)}`);
  const tickets = listed ? ticketsOf(listed.elderly, listed.child) : ticketsOf(answer?.elderly, answer?.child);
  const route = settled(path)?.route;
  const minutes = listed?.minutes ?? settled(path)?.minutes ?? answer?.minutes;
  const departure = answer && when.isNow ? departureOf(answer, when) : null;
  const notes: string[] = [];
  if (listed?.promote) notes.push(TRTC_PROMOTE_NOTE);
  if (!answer) notes.push(`${when.isNow ? 'Next train and first/last train' : 'First/last train'} unavailable: Taipei Metro's route planner did not answer (${reason(plan)}).`);
  if (!when.isNow) notes.push('Taipei Metro gives next trains only for now.');
  const first = answer?.firstTrain;
  const last = answer?.lastTrain;
  return {
    network: 'trtc',
    from: stationNode(from),
    to: stationNode(to),
    fare,
    ...(tickets.length > 0 ? { tickets } : {}),
    ...(minutes !== undefined ? { minutes } : {}),
    ...(route ? { route } : {}),
    ...(departure ? { departures: [departure] } : {}),
    ...(first ? { firstTrain: first } : {}),
    ...(last ? { lastTrain: first ? clock(after(last, clockMinutes(first))) : last } : {}),
    ...(notes.length > 0 ? { notes } : {}),
    sources: answer ? [trtcFarePage(fromSid, toSid), TRTC_ROUTE_PLAN_PAGE] : [trtcFarePage(fromSid, toSid)],
  };
}

export const trtcSource: NetworkSource = { network: 'trtc', quote };

export const trtcStatus: StatusSource = {
  operator: 'trtc',
  status: (deps) => deps.memo('trtc-status', STATUS_TTL_MS, async () => {
    const html = await railText(deps.fetchFn, TRTC_STATUS_PAGE, { headers: browserHeaders(TRTC_STATUS_PAGE) }, deps.signal);
    return parseAbnormal(html, TRTC_STATUS_PAGE);
  }),
};
