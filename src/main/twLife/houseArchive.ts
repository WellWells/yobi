import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import AdmZip from 'adm-zip';
import { writeFileAtomic } from '../atomicWrite';
import type { Dataset } from '../twData/datasetStore';
import { csvRecords, numberOrNull, rocDay } from '../twData/twValues';
import { issueWindow } from './houseCoverage';
import { DAY, MINUTE, source } from './lifeSources';
import { fold } from './places';
import { checkedRows, tableRows } from './rowQuality';

const HOST = 'https://plvr.land.moi.gov.tw/';
const SUFFIX = { sale: 'a', presale: 'b', rent: 'c' } as const;
export type Kind = keyof typeof SUFFIX;

interface Archive {
  dates: string[];
  file: string;
  bytes?: Buffer;
}

export function seasons(from: string, today: string, kind: Kind): string[] {
  const [year, month] = today.split('-').map(Number);
  const names: string[] = [];
  let quarter = year * 4 + Math.floor((month - 1) / 3) - 1;
  while (names.length < 5) {
    const y = Math.floor(quarter / 4);
    const q = quarter % 4 + 1;
    const end = new Date(Date.UTC(y, q * 3 - (kind === 'sale' ? 1 : 2), 10)).toISOString().slice(0, 10);
    if (end < from) break;
    names.push(`${y - 1_911}S${q}`);
    quarter--;
  }
  return names;
}

function member(zip: AdmZip, name: string, max: number): string {
  const entry = zip.getEntry(name);
  if (!entry || entry.header.size > max) throw new Error(`Invalid archive member: ${name}`);
  return entry.getData().toString('utf8');
}

function compact(zip: AdmZip): Buffer {
  const slim = new AdmZip();
  for (const entry of zip.getEntries()) {
    if (!/^(?:[a-z]_lvr_land_[abc]\.csv|build_time\.xml|manifest\.csv)$/u.test(entry.entryName)) continue;
    if (entry.header.size > 60_000_000) throw new Error('Oversized transaction file');
    slim.addFile(entry.entryName, entry.getData());
  }
  return slim.toBuffer();
}

export function archive(today: string, dir?: string, edition?: string): Dataset<Archive> {
  const history = edition?.includes('-');
  const id = `tw-lvr-${edition?.toLowerCase() ?? 'current'}`;
  const endpoint = edition ? `DownloadSeason?season=${edition}&` : 'Download?';
  const url = history ? `${HOST}DownloadHistory?type=history&fileName=${edition!.replaceAll('-', '')}`
    : `${HOST}${endpoint}type=zip&fileName=lvr_landcsv.zip`;
  const fresh = [1, 11, 21].includes(Number(today.slice(-2))) ? 60 * MINUTE : DAY;
  const persist = !!(edition && dir);
  const ttl = history ? 3_650 * DAY : edition ? 90 * DAY : fresh;
  return {
    ...source<Archive>(id, `內政部－實價登錄 ${edition ?? '本期'}`, url, 'https://lvr.land.moi.gov.tw/', async (bytes) => {
      const zip = new AdmZip(bytes);
      const period = member(zip, 'build_time.xml', 50_000).match(/<lvr_time>([^<]+)<\/lvr_time>/u)?.[1];
      if (!period) throw new Error('Missing transaction period');
      const files = csvRecords(member(zip, 'manifest.csv', 500_000), ['name', 'description']);
      if (!files.length || files.some((f) => !zip.getEntry(f.name))) throw new Error('Incomplete transaction manifest');
      const dates = [...period.matchAll(/(\d{3})年(\d{1,2})月(\d{1,2})日/gu)].map(([, y, m, d]) =>
        rocDay(`${y}${m.padStart(2, '0')}${d.padStart(2, '0')}`) ?? '');
      if (dates.length !== 6 || dates.some((d, i) => !d || (i % 2 && d < dates[i - 1]))) {
        throw new Error('Invalid transaction period');
      }
      if (history && edition) {
        for (const [i, kind] of (['sale', 'rent', 'presale'] as const).entries()) {
          const expected = issueWindow(edition, kind);
          if (dates[i * 2] !== expected.from || dates[i * 2 + 1] !== expected.through) {
            throw new Error('Wrong transaction release');
          }
        }
      }
      const file = `${id}-${dates[1]}.zip`;
      if (!dir || !persist) return { dates, file, bytes };
      await fs.mkdir(dir, { recursive: true });
      await writeFileAtomic(path.join(dir, file), history ? compact(zip) : bytes);
      return { dates, file };
    }, ttl, history ? ttl : edition ? 365 * DAY : 7 * DAY, (a) => a.dates[1]),
    maxBytes: 100_000_000, onDisk: persist,
  };
}

export async function cityRows(a: Archive, city: string, kind: Kind, dir?: string) {
  const zip = new AdmZip(a.bytes ?? await fs.readFile(path.join(dir!, path.basename(a.file))));
  const files = csvRecords(member(zip, 'manifest.csv', 500_000), ['name', 'description']);
  const file = files.find((f) => fold(f.description).startsWith(fold(city)) &&
    f.name.endsWith(`_lvr_land_${SUFFIX[kind]}.csv`));
  if (!file) throw new Error('City table absent from transaction manifest');
  const text = member(zip, file.name, 60_000_000);
  const keys = ['鄉鎮市區', '交易標的', '土地位置建物門牌', '建物型態', '單價元平方公尺', '備註', '編號',
    ...(kind === 'presale' ? ['解約情形'] : []),
    ...(kind === 'rent' ? ['租賃年月日', '總額元', '建物總面積平方公尺'] : ['交易年月日', '總價元', '建物移轉總面積平方公尺'])];
  return checkedRows(tableRows(text, keys, true), (row) => {
    const r = Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v.trim()]));
    const date = rocDay(r.交易年月日 ?? r.租賃年月日);
    const total = numberOrNull(r.總價元 ?? r.總額元);
    const area = numberOrNull(r.建物移轉總面積平方公尺 ?? r.建物總面積平方公尺);
    const unit = numberOrNull(r.單價元平方公尺);
    const unitOptional = ['車位', '土地'].includes(r.交易標的) || area === 0 || total === 0;
    if (!date || !r.鄉鎮市區 || !r.交易標的 || !r.土地位置建物門牌 || !r.編號 || total === null || total < 0 ||
        area === null || area < 0 || (unit === null ? !unitOptional || r.單價元平方公尺 !== '' : unit < 0)) {
      throw new Error('Invalid transaction row');
    }
    return [{ r, date, area, total, unit }];
  });
}
