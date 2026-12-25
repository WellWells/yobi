import { errorText } from '../../shared/errorText';
import { RailCache } from './railCache';
import type { Cached } from './railCache';
import type { FetchFn } from './railHttp';
import { fetchOdsFile, fetchOdsList, findOdsFileLink, listOdsDates } from './odsSource';
import { TdxQuota } from './quota';
import { TdxClient, TdxNoKeyError, TdxQuotaError } from './tdxClient';
import type { TdxCredentials } from './tdxClient';
import { TDX_PATHS, parseAlerts, parseThsrDaily, parseThsrSeats, parseTraDelays } from './tdxSources';
import type { SeatInfo, TraDelay } from './tdxSources';
import { searchThsrWeb } from './thsrWebSource';
import type { ThsrSearchResult } from './thsrWebSource';
import { fetchTraFares } from './traFareSource';
import type { TraFares } from './traFareSource';
import { fetchTraTrainOffers } from './traTrainOfferSource';
import type { TraTrainOffers } from './traTrainOfferSource';
import { fetchTraTrainLive } from './traWebSource';
import type { TraTrainLive } from './traWebSource';
import { nodeId } from './railTypes';
import type { RailNode, RailTrain } from './railTypes';
import { addDays } from './railTime';
import { stationName, thsrWebCode } from './stations';

const HOUR = 3_600_000;
const MINUTE = 60_000;
export const LIVE_FLOOR = { traDelay: 2 * MINUTE, thsrSeats: 5 * MINUTE, alerts: 30 * MINUTE } as const;

export interface RailDataDeps {
  fetchFn: FetchFn;
  cacheDir: string | null;
  credentials: () => TdxCredentials | null;
  now: () => Date;
}

export class NotPublishedError extends Error {}

export interface Live<T> {
  value?: T;
  at?: number;
  unavailable?: string;
}

export class RailData {
  readonly quota: TdxQuota;
  readonly cache: RailCache;
  private readonly tdx: TdxClient;

  constructor(private readonly deps: RailDataDeps) {
    this.quota = new TdxQuota(deps.now);
    this.cache = new RailCache(deps.cacheDir, () => deps.now().getTime());
    this.tdx = new TdxClient({ fetchFn: deps.fetchFn, credentials: deps.credentials, quota: this.quota, now: () => deps.now().getTime() });
  }

  traTimetable(date: string, signal?: AbortSignal): Promise<Cached<RailTrain[]>> {
    return this.cache.stored<RailTrain[]>(`ods-${date}`, 6 * HOUR, async () => {
      const list = await this.cache.memo('ods-list', 6 * HOUR, () => fetchOdsList(this.deps.fetchFn, signal));
      const link = findOdsFileLink(list.value, date);
      if (!link) {
        const last = listOdsDates(list.value).sort().at(-1);
        const why = `TRA has not published a timetable for ${date}`;
        throw last && last < date ? new NotPublishedError(why) : new Error(why);
      }
      return { value: await fetchOdsFile(this.deps.fetchFn, link, signal) };
    });
  }

  thsrTimetable(date: string, signal?: AbortSignal): Promise<Cached<RailTrain[]>> {
    if (!this.tdx.hasKey()) return Promise.reject(new TdxNoKeyError());
    return this.cache.stored<RailTrain[]>(`thsr-${date}`, 2 * HOUR, async (previous) => {
      if (!this.quota.canSpendTimetable()) throw new TdxQuotaError();
      const result = await this.tdx.get(TDX_PATHS.thsrDaily(date), { ifModifiedSince: previous?.meta, signal });
      if (result.status === 304) return 'unchanged';
      const trains = parseThsrDaily(result.body);
      if (trains.length === 0) throw new Error(`THSR has not published a timetable for ${date}`);
      return { value: trains, ...(result.lastModified ? { meta: result.lastModified } : {}) };
    });
  }

  thsrWeb(from: RailNode, to: RailNode, date: string, signal?: AbortSignal): Promise<Cached<ThsrSearchResult>> {
    const fromWeb = thsrWebCode(from);
    const toWeb = thsrWebCode(to);
    if (!fromWeb || !toWeb) return Promise.reject(new Error(`Not a THSR station pair: ${from} → ${to}`));
    return this.cache.memo(`thsrweb-${nodeId(from)}-${nodeId(to)}-${date}`, 6 * HOUR, () =>
      searchThsrWeb(this.deps.fetchFn, { fromWeb, toWeb, to, date, time: '06:00' }, signal));
  }

  traFares(from: RailNode, to: RailNode, date: string, signal?: AbortSignal): Promise<Cached<TraFares>> {
    return this.cache.memo(`trafare-${nodeId(from)}-${nodeId(to)}-${date}`, 6 * HOUR, () =>
      fetchTraFares(this.deps.fetchFn, nodeId(from), nodeId(to), date, signal));
  }

  traTrainOffers(from: RailNode, to: RailNode, date: string, unreserved: boolean, signal?: AbortSignal): Promise<Cached<TraTrainOffers>> {
    const station = (node: RailNode) => `${nodeId(node)}-${stationName(node)}`;
    return this.cache.memo(`traoffers-${nodeId(from)}-${nodeId(to)}-${date}-${unreserved ? 'free' : 'normal'}`, 30 * MINUTE, () =>
      fetchTraTrainOffers(this.deps.fetchFn, station(from), station(to), date, { unreserved }, signal));
  }

  traTrainLive(trainNo: string, date: string, signal?: AbortSignal): Promise<Cached<TraTrainLive | null>> {
    return this.cache.memo(`traweb-${trainNo}-${date}`, MINUTE, () => fetchTraTrainLive(this.deps.fetchFn, trainNo, date, signal));
  }

  private unavailableReason(): string {
    return this.quota.exhausted()
      ? 'TDX daily allowance is used up until midnight'
      : "the rest of today's TDX allowance is kept for timetables";
  }

  hasTdxKey(): boolean {
    return this.tdx.hasKey();
  }

  private async live<T>(key: string, floorMs: number, load: () => Promise<T>): Promise<Live<T>> {
    if (!this.tdx.hasKey()) return { unavailable: new TdxNoKeyError().message };
    if (!this.quota.canSpendLive()) {
      const held = this.cache.peek<T>(key);
      return held ? { value: held.value, at: held.at, unavailable: this.unavailableReason() } : { unavailable: this.unavailableReason() };
    }
    try {
      const result = await this.cache.memo(key, this.quota.liveInterval(floorMs), load);
      return { value: result.value, at: result.at, ...(result.stale ? { unavailable: result.stale.error } : {}) };
    } catch (err) {
      return { unavailable: err instanceof TdxQuotaError ? this.unavailableReason() : errorText(err) };
    }
  }

  traDelays(signal?: AbortSignal): Promise<Live<Map<string, TraDelay>>> {
    return this.live('tra-delay', LIVE_FLOOR.traDelay, async () => {
      const result = await this.tdx.get(TDX_PATHS.traDelay, { signal });
      if (result.status === 304) throw new Error('TDX answered 304 to a plain request');
      return parseTraDelays(result.body);
    });
  }

  thsrSeats(station: RailNode, signal?: AbortSignal): Promise<Live<Map<string, SeatInfo>>> {
    return this.live(`thsr-seats-${nodeId(station)}`, LIVE_FLOOR.thsrSeats, async () => {
      const result = await this.tdx.get(TDX_PATHS.thsrSeats(nodeId(station)), { signal });
      if (result.status === 304) throw new Error('TDX answered 304 to a plain request');
      return parseThsrSeats(result.body);
    });
  }

  alerts(signal?: AbortSignal): Promise<Live<{ thsr: string[]; tra: string[] }>> {
    return this.live('alerts', LIVE_FLOOR.alerts, async () => {
      const [thsr, tra] = await Promise.all([
        this.tdx.get(TDX_PATHS.thsrAlert, { signal }),
        this.tdx.get(TDX_PATHS.traAlert, { signal }),
      ]);
      return {
        thsr: thsr.status === 200 ? parseAlerts(thsr.body, 'thsr') : [],
        tra: tra.status === 200 ? parseAlerts(tra.body, 'tra') : [],
      };
    });
  }

  sweep(today: string): Promise<void> {
    return this.cache.sweep(addDays(today, -1));
  }
}
