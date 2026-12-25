import type { Dataset } from '../twData/datasetStore';
import { rocDay } from '../twData/twValues';

export const DAY = 86_400_000;
export const SOURCES = ['active', 'suspended', 'pcc', 'inactive'] as const;
export type Source = typeof SOURCES[number];

export interface Metadata {
  source: Source;
  schema: number;
  checked: number;
  date: string;
  count: number;
  sha256: string;
  etag?: string;
  modified?: string;
}

export const SCHEMA = 1;
const FIA = 'https://eip.fia.gov.tw/data/';
export const TAX_PAGE = 'https://www.etax.nat.gov.tw/etwmain/etw113w1/ban/query';
const PCC_PAGE = 'https://web.pcc.gov.tw/vms/rvlm/rvlmPublicSearch/';

function dataset(id: Source, name: string, url: string, maxBytes: number): Dataset<Metadata> {
  return {
    id, name, url, page: id === 'pcc' ? PCC_PAGE : TAX_PAGE, freshMs: DAY, maxStaleMs: (id === 'pcc' ? 2 : 7) * DAY, maxBytes,
    parse(body) {
      const meta = JSON.parse(body.toString()) as Metadata;
      if (meta.schema !== SCHEMA || meta.source !== id || !meta.date || !Number.isFinite(meta.checked) || !meta.sha256) {
        throw new Error('Invalid registry index');
      }
      return meta;
    },
    dataDate: (meta) => meta.date,
  };
}

export const FILES = {
  active: dataset('active', '財政部－全國營業中稅籍', `${FIA}BGMOPEN1.zip`, 150_000_000),
  suspended: dataset('suspended', '財政部－停業稅籍', `${FIA}BGMOPEN1X.csv`, 100_000_000),
  inactive: dataset('inactive', '財政部－其他非營業稅籍', `${FIA}BGMOPEN1Y.csv`, 750_000_000),
  pcc: dataset('pcc', '公共工程委員會－拒絕往來廠商', 'https://web.pcc.gov.tw/vms/rvlm/rvlmPublicSearch/queryRVFile/json', 20_000_000),
};

export function validBusinessId(id: string): boolean {
  if (!/^\d{8}$/u.test(id) || id === '00000000') return false;
  const sum = [1, 2, 1, 2, 1, 2, 4, 1].reduce((total, weight, i) => {
    const product = weight * Number(id[i]);
    return total + Math.floor(product / 10) + product % 10;
  }, 0);
  return sum % 5 === 0 || (id[6] === '7' && (sum + 1) % 5 === 0);
}

export function companyKey(value: string): string {
  return value.normalize('NFKC').replaceAll('臺', '台').replace(/\s/gu, '').toUpperCase();
}

export function rejection(row: Record<string, string>) {
  return {
    company_id: row.id, name: row.name, agency: row.agency, case_no: row.case_no,
    effective: rocDay(row.start.slice(0, 7)), expires: rocDay(row.end.slice(0, 7)), reason: row.reason,
  };
}
