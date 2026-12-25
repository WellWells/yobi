import { errorText } from '../../shared/errorText';
import { readCappedBody } from '../net/cappedBody';
import { isIsoDate } from '../rail/railTime';
import { DatasetStore, sourceNote, type Dataset, type DatasetStoreDeps, type SourceNote, type UnreadSource } from '../twData/datasetStore';
import { DAY, TAX_PAGE } from './companySources';

const ROOT = 'https://eip.fia.gov.tw/OAI/';
const TYPES = {
  businessRegistration: '財政部－營業中稅籍',
  nonBusinessUnit: '財政部－非營利事業機關團體',
  schoolBanData: '財政部－各級學校統一編號',
} as const;
type Endpoint = keyof typeof TYPES;
export type Row = Record<string, string>;
export interface Notes {
  sources: SourceNote[];
  unread: UnreadSource[];
}

export function within<T>(job: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(signal.reason);
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
    job.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

const DOCS: Dataset<string | null> = {
  id: 'fia-docs', name: '財政部－Open API', url: `${ROOT}v3/api-docs`, page: TAX_PAGE,
  freshMs: DAY, maxStaleMs: 0, maxBytes: 256_000, onDisk: false,
  parse(body) {
    const description = String(JSON.parse(body.toString()).info?.description ?? '');
    const stamp = description.match(/最後資料同步時間\D*(\d{4}-\d\d-\d\d (?:[01]\d|2[0-3]):[0-5]\d)/u)?.[1];
    return stamp && isIsoDate(stamp.slice(0, 10)) ? stamp : null;
  },
  dataDate: (value) => value,
};

function parse(body: Buffer, endpoint: Endpoint, id: string): Row | null | 'invalid_id' {
  const r = JSON.parse(body.toString());
  if (r === null || r === 'invalid_id') return r;
  if (r.ban !== id) throw new Error('Unexpected business ID');
  if (endpoint !== 'businessRegistration') {
    if (!r.unitNm || !r.hsnNm) throw new Error('Missing unit name or city');
    return {
      id, source: endpoint === 'schoolBanData' ? 'school' : 'nonprofit',
      name: r.unitNm, city: r.hsnNm, modified: r.modifyDate, reason: r.modifyReasonNm ?? r.modifyReason,
    };
  }
  if (!r.businessNm || !r.businessAddress) throw new Error('Missing business name or address');
  return {
    id, source: 'active', name: r.businessNm, address: r.businessAddress, capital: String(r.capitalAmount ?? ''),
    founded: r.businessSetupDate, invoice: r.isUseInvoice, headquarters: r.headquartersBan, type: r.businessType,
    industries: [r.industryNm, r.industryNm1, r.industryNm2, r.industryNm3].filter(Boolean).join('\n'),
  };
}

export class CompanyApi {
  private readonly readers: DatasetStore[];
  private readonly waiting = new Map<string, AbortSignal>();
  private sync?: { until: number; value: Promise<string | null> };

  constructor(deps: DatasetStoreDeps, signal: AbortSignal) {
    const fetchFn = deps.fetchFn ?? fetch;
    this.readers = Array.from({ length: 3 }, () => new DatasetStore({
      ...deps, dir: null,
      fetchFn: async (url, init) => {
        signal.throwIfAborted();
        this.waiting.get(url)?.throwIfAborted();
        const res = await fetchFn(url, { ...init, signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]) });
        if (url === DOCS.url || (!res.ok && res.status !== 400 && res.status !== 404)) return res;
        const body = await readCappedBody(res, 64_000);
        if (res.status === 404 && body?.length === 0) return Response.json(null);
        if (!body?.length || body.toString().trimStart()[0] !== '{') throw new Error(`Invalid API response (HTTP ${res.status})`);
        if (res.status === 400 && JSON.parse(body.toString()).status === 400) return Response.json('invalid_id');
        if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
        return new Response(body.toString());
      },
    }));
  }

  private syncTime() {
    const reader = this.readers[0];
    if (!this.sync || reader.now() >= this.sync.until) {
      const value = reader.read(DOCS).then((r) => r.stale ? null : r.value).catch(() => null);
      this.sync = { until: reader.now() + DAY, value };
    }
    return this.sync.value;
  }

  async lookup(id: string, notes: Notes, signal: AbortSignal) {
    const reader = this.readers[Number(id) % this.readers.length];
    const date = this.syncTime();
    for (const endpoint of Object.keys(TYPES) as Endpoint[]) {
      signal.throwIfAborted();
      const url = `${ROOT}api/${endpoint}/${id}`;
      const name = TYPES[endpoint];
      try {
        this.waiting.set(url, signal);
        const job = reader.read({
          id: `fia-${endpoint.toLowerCase()}-${id}`, name, url, page: TAX_PAGE, onDisk: false,
          freshMs: 600_000, maxStaleMs: 0, maxBytes: 64_000,
          parse: (body) => parse(body, endpoint, id), dataDate: () => null,
        }).finally(() => {
          if (this.waiting.get(url) === signal) this.waiting.delete(url);
        });
        const [reading, dataDate] = await within(Promise.all([job, date]), signal);
        if (reading.stale) throw new Error(reading.stale.error);
        notes.sources.push(sourceNote({ ...reading, dataDate }));
        if (reading.value !== null) return reading.value;
      } catch (error) {
        notes.unread.push({ name, url, error: errorText(error) });
        if (endpoint === 'businessRegistration' || signal.aborted) break;
      }
    }
    return notes.unread.some((s) => s.url.endsWith(`/${id}`)) ? 'unread' : null;
  }
}
