import { haversineKm } from '../../shared/aqiScale';
import { TAIWAN_TOWNS } from '../flow/skills/taiwanPlacesData';
import { isIsoDate } from '../rail/railTime';
import type { DatasetStore } from '../twData/datasetStore';
import { numberOrNull } from '../twData/twValues';
import { collect, empty, MINUTE, source } from './lifeSources';
import { fold, resolvePlace } from './places';
import { checkedRows, jsonRows, skipped, tableRows } from './rowQuality';

const feeds = [
  ['臺北市', 'tpe', 'https://tcgbusfs.blob.core.windows.net/dotapp/youbike/v2/youbike_immediate.json'],
  ['新北市', 'ntpc', 'https://data.ntpc.gov.tw/api/datasets/010e5b15-3823-4b20-b401-b1cf000550c5/csv/file'],
  ['臺中市', 'txg', 'https://newdatacenter.taichung.gov.tw/api/v1/no-auth/resource.download?rid=bf0fee92-9980-418c-a095-2eacf2eb49f6'],
] as const;
const supported = feeds.map(([city]) => city);
const LIMIT = 15;

function station(city: string, row: Record<string, unknown>) {
  const lat = numberOrNull(row.latitude ?? row.lat);
  const lon = numberOrNull(row.longitude ?? row.lng);
  const available = numberOrNull(row.available_rent_bikes ?? row.sbi_quantity ?? row.sbi);
  const spaces = numberOrNull(row.available_return_bikes ?? row.bemp);
  const time = String(row.srcUpdateTime ?? row.mday ?? '').replace(
    /^(\d{4})(\d\d)(\d\d)T?(\d\d)(\d\d)(\d\d)$/u, '$1-$2-$3 $4:$5:$6',
  );
  if (!row.sna || !row.sarea || row.ar == null || !['0', '1'].includes(String(row.act)) ||
      lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180 ||
      available === null || spaces === null || ![available, spaces].every((n) => Number.isInteger(n) && n >= 0) ||
      !isIsoDate(time.slice(0, 10)) || !/^.{10} (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/u.test(time)) {
    throw new Error('Invalid YouBike station');
  }
  const details = String(row.sbi_detail ?? '').split(',');
  const regular = numberOrNull(row.yb2_quantity ?? details[0]);
  const electric = numberOrNull(row.eyb_quantity ?? details[1]);
  if ([regular, electric].some((n) => n !== null && (!Number.isInteger(n) || n < 0))) {
    throw new Error('Invalid YouBike count');
  }
  return {
    city, district: String(row.sarea), station: String(row.sna), address: String(row.ar), lat, lon,
    in_service: String(row.act) === '1', available_bikes: available, available_docks: spaces,
    ...(regular !== null ? { regular_bikes: regular } : {}),
    ...(electric !== null ? { electric_bikes: electric } : {}),
    updated_at: time,
  };
}

function stations(city: string, body: Buffer) {
  const fields = ['sna', 'sarea', 'ar', 'act', 'mday'];
  const rows = city === '新北市' ? tableRows(body.toString(), fields) : jsonRows(body.toString());
  if (!rows.length) throw new Error('Empty station list');
  return checkedRows(rows, (row) => [station(city, row)]);
}

const datasets = feeds.map(([city, id, url]) => ({
  ...source(`tw-youbike-${id}-v2`, `${city} YouBike 2.0`, url, 'https://www.youbike.com.tw/region/main/stations/', (body) => stations(city, body), 30_000,
    2 * MINUTE, ({ rows }) => rows.reduce((t, r) => t > r.updated_at ? t : r.updated_at, '')),
  onDisk: false, rosterSize: ({ rows }: ReturnType<typeof stations>) => rows.length,
}));

export async function youbike(store: DatasetStore, place: string, lat?: number, lon?: number) {
  const { city, district, rest, ambiguous } = resolvePlace(place);
  if (ambiguous) return empty('ambiguous_place', ambiguous);
  if ((lat === undefined) !== (lon === undefined) || (!place && lat === undefined) ||
      (lat !== undefined && !(Math.abs(lat) <= 90 && Math.abs(lon!) <= 180))) {
    throw new Error('Provide a place or both latitude and longitude');
  }
  let selected = datasets.map((dataset, i) => ({ dataset, of: supported[i] })).filter(({ of }) => !city || city === of);
  if (lat !== undefined && lon !== undefined) {
    const distance = (t: typeof TAIWAN_TOWNS[number]): number => haversineKm(lat, lon, t[2], t[3]);
    const nearest = TAIWAN_TOWNS.reduce((a, b) => distance(a) < distance(b) ? a : b);
    if (!supported.some((c) => c === nearest[0]) || distance(nearest) > 35) selected = [];
    else selected = selected.filter(({ of }) => (of === '臺中市') === (nearest[0] === '臺中市'));
  }
  if (!selected.length) return empty('unsupported_city', supported);
  const { values, ...notes } = await collect(store, selected.map(({ dataset }) => dataset));
  const needle = (city && !district && rest && !fold(place).startsWith(fold(city)) ? fold(place) : rest).toLowerCase();
  const matches = values.flatMap((v) => v.rows).filter((s) => (!district || fold(s.district) === fold(district)) &&
    (!needle || [s.station, s.address, s.district].some((text) => fold(text).toLowerCase().includes(needle))))
    .map((s) => ({
      ...s, distance_km: lat === undefined ? undefined : Number(haversineKm(lat, lon!, s.lat, s.lon).toFixed(3)),
    })).sort((a, b) => (a.distance_km ?? 0) - (b.distance_km ?? 0));
  return {
    ...notes, ...skipped(values), status: matches.length ? 'matches' : notes.complete ? 'no_match' : 'unknown',
    total: matches.length, shown: Math.min(matches.length, LIMIT), stations: matches.slice(0, LIMIT),
  };
}
