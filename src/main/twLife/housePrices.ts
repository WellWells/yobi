import { errorText } from '../../shared/errorText';
import { taipeiClock } from '../rail/railTime';
import { sourceNote, type SourceNote, type UnreadSource } from '../twData/datasetStore';
import { archive, cityRows, seasons, type Kind } from './houseArchive';
import { coverage, historyIssues, type Period } from './houseCoverage';
import { empty, type LifeDeps } from './lifeSources';
import { fold, resolvePlace } from './places';

const SQM_PER_PING = 3.305785;
const SPECIAL = {
  related_party: /親友|員工|共有人|特殊關係/u,
  debt_settlement: /債權債務關係影響|債務抵償/u,
  urgent: /急買急賣/u,
  negotiated_purchase: /協議價購/u,
  reserved_land: /公共設施保留地/u,
  irregular_land: /畸零地/u,
  defect: /瑕疵/u,
  forced: /受迫/u,
  government_sale: /政府(?:機關)?標讓售/u,
  parking_only: /僅車位交易/u,
} as const;
const LIMIT = 10;

interface Deal {
  date: string;
  address: string;
  building_type: string;
  area_sqm: number;
  area_ping: number;
  total_ntd: number;
  unit_ntd_per_ping: number;
}

function summarize(rows: Deal[], field: 'unit_ntd_per_ping' | 'total_ntd') {
  if (!rows.length) return null;
  const values = rows.map((r) => r[field]).sort((a, b) => a - b);
  function quantile(p: number): number {
    const point = (values.length - 1) * p;
    const low = Math.floor(point);
    return Math.round(values[low] + (values[Math.ceil(point)] - values[low]) * (point - low));
  }
  return { q1: quantile(0.25), median: quantile(0.5), q3: quantile(0.75) };
}

function startDay(today: string, months: number): string {
  const [year, month, day] = today.split('-').map(Number);
  const last = new Date(Date.UTC(year, month - months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - months - 1, Math.min(last, day))).toISOString().slice(0, 10);
}

export async function housePrices({ store, archiveDir }: LifeDeps, args: Record<string, unknown>) {
  const cityName = String(args.city ?? '').trim();
  const districtName = String(args.district ?? '').trim();
  const road = fold(String(args.road ?? ''));
  const building = fold(String(args.building_type ?? ''));
  const kind = String(args.kind ?? 'sale') as Kind;
  const months = Number(args.months ?? 6);
  if (!cityName || !districtName || !['sale', 'presale', 'rent'].includes(kind) ||
      !Number.isInteger(months) || months < 1 || months > 12) {
    throw new Error('Provide city, district, sale/presale/rent and 1–12 months');
  }
  const { city, district, ambiguous, rest } = resolvePlace(`${cityName}${districtName}`);
  if (!city || !district || rest || ambiguous) return empty('invalid_place', ambiguous);
  const through = taipeiClock(new Date(store.now())).date;
  const from = startDay(through, months);
  const sources: SourceNote[] = [];
  const unread: UnreadSource[] = [];
  const periods: Period[] = [];
  const deals: Deal[] = [];
  const seen = new Set<string>();
  let excluded_special = 0;
  let excluded_other = 0;
  let skipped_rows = 0;
  const excluded_by_reason: Record<string, number> = {};
  const editions = [undefined, ...historyIssues(from, through, kind), ...seasons(from, through, kind)];
  for (const edition of editions) {
    const dataset = archive(through, archiveDir, edition);
    try {
      const reading = await store.read(dataset);
      if (reading.stale?.expired) {
        sources.push(sourceNote(reading));
        continue;
      }
      const table = await cityRows(reading.value, city, kind, archiveDir);
      skipped_rows += table.skipped_rows;
      const index = kind === 'sale' ? 0 : kind === 'rent' ? 2 : 4;
      const dates = reading.value.dates;
      periods.push({ from: dates[index], through: dates[index + 1] });
      const note = sourceNote(reading);
      sources.push({ ...note, data_date: dates[index + 1] });
      for (const { r, date, area, unit, total } of table.rows) {
        if (fold(r.鄉鎮市區) !== fold(district)) continue;
        if (date < from || date > through) continue;
        if (!fold(r.土地位置建物門牌).includes(road) || !fold(r.建物型態).includes(building)) continue;
        if (r.編號 && seen.has(r.編號)) continue;
        seen.add(r.編號);
        const reasons = Object.entries(SPECIAL).filter(([name, pattern]) =>
          pattern.test(r.備註) || (name === 'parking_only' && r.交易標的 === '車位')).map(([name]) => name);
        if (r.解約情形) reasons.push('cancelled');
        if (reasons.length) {
          for (const reason of reasons) excluded_by_reason[reason] = (excluded_by_reason[reason] ?? 0) + 1;
          excluded_special++;
          continue;
        }
        if (!area || !unit || !total) {
          excluded_other++;
          continue;
        }
        deals.push({
          date, address: r.土地位置建物門牌, building_type: r.建物型態,
          area_sqm: area, area_ping: Number((area / SQM_PER_PING).toFixed(2)),
          total_ntd: total, unit_ntd_per_ping: unit * SQM_PER_PING,
        });
      }
    } catch (err) {
      unread.push({ name: dataset.name, url: dataset.page, error: errorText(err) });
    }
  }
  deals.sort((a, b) => b.date.localeCompare(a.date));
  return {
    sources, unread, city, district, kind, from, through,
    coverage: coverage(from, through, kind, periods),
    status: !periods.length ? 'unknown' : deals.length ? 'matches' : 'no_sample_in_read_periods',
    total: deals.length, shown: Math.min(LIMIT, deals.length), excluded_special, excluded_by_reason, excluded_other,
    ...(skipped_rows ? { skipped_rows } : {}),
    small_sample: deals.length < 5, unit_ntd_per_ping: summarize(deals, 'unit_ntd_per_ping'),
    total_ntd: summarize(deals, 'total_ntd'),
    samples: deals.slice(0, LIMIT).map((d) => ({ ...d, unit_ntd_per_ping: Math.round(d.unit_ntd_per_ping) })),
  };
}
