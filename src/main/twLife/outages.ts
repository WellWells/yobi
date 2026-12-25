import AdmZip from 'adm-zip';
import { addDays, isIsoDate } from '../rail/railTime';
import { taipeiMinute, type DatasetStore } from '../twData/datasetStore';
import { csvRecords, rocDay } from '../twData/twValues';
import { isBoundary, matchArea } from './address';
import { collect, empty, MINUTE, source } from './lifeSources';
import { fold, resolvePlace } from './places';
import { checkedRows, jsonRows, skipped, tableRows } from './rowQuality';

interface Notice {
  provider: 'water' | 'power' | 'taipei_water';
  id: string;
  city?: string;
  district?: string;
  area: string;
  pressure?: boolean;
  start: string;
  end: string;
  daily_hours?: string;
  status: string;
  reason?: string;
}

function field(value: unknown): string {
  return value == null || value === 'null' ? '' : String(value);
}

function state(value: string, reason = ''): string {
  if (/取消|撤銷/u.test(value) || /已取消|已撤銷/u.test(reason)) return 'cancelled';
  if (/已恢復|已復[水電]|已結案/u.test(value) || /已恢復供[水電]|已復[水電]/u.test(reason)) return 'restored';
  return 'scheduled';
}

function timestamp(value: string): string {
  const stamp = value.trim().replaceAll('/', '-').replace('T', ' ').slice(0, 16);
  if (!isIsoDate(stamp.slice(0, 10)) || !/ (?:[01]\d|2[0-3]):[0-5]\d$/u.test(stamp)) throw new Error('Invalid outage time');
  return stamp;
}

function water(body: Buffer) {
  return checkedRows(jsonRows(body.toString()), (r) => {
    const notices: Notice[] = [];
    if (!field(r.案件編號).trim() || !field(r.影響縣市).trim() ||
        !field(r.影響行政區).trim() || !('降壓地區' in r)) throw new Error('Incomplete water record');
    const common = {
      provider: 'water' as const, id: field(r.案件編號), city: field(r.影響縣市), district: field(r.影響行政區),
      start: timestamp(field(r.案件日期時間)), end: timestamp(field(r.恢復日期時間)),
      status: state([r.案件狀態, r.狀態, r.案件類型].map(field).join(' '), [r.停水原因, r.降壓原因].map(field).join(' ')),
    };
    const area = field(r.停水地區);
    const pressure = field(r.降壓地區);
    if (!('停水地區' in r) || (!area.trim() && !pressure.trim() && !common.district) ||
        common.end < common.start) throw new Error('Invalid water notice');
    if (area || !pressure) notices.push({ ...common, area, reason: field(r.停水原因) });
    if (pressure) notices.push({ ...common, area: pressure, pressure: true, reason: field(r.降壓原因) });
    return notices;
  });
}

function taipeiWater(body: Buffer) {
  const rows = jsonRows(body.toString());
  if (!rows.length) throw new Error('No verifiable Taipei Water records');
  return checkedRows(rows, (r) => {
    const id = field(r.SW_No).trim();
    const area = field(r.SW_Area).trim();
    const [first, last] = field(r.Date).split('~').map((day) => rocDay(day.replace(/[年月]/gu, '/').replace('日', '')));
    const [from, to] = field(r.Time).split('~').map((time) => time.trim());
    if (!id || !area || !first || !last || last < first || !to) throw new Error('Incomplete Taipei Water record');
    const notice: Notice = {
      provider: 'taipei_water', id, area,
      start: timestamp(`${first} ${from}`), end: timestamp(`${to > from ? last : addDays(last, 1)} ${to}`),
      ...(first === last ? {} : { daily_hours: `${from}~${to}` }), status: state(area),
    };
    if (/水壓/u.test(area) && !area.includes('停水')) notice.pressure = true;
    return [notice];
  });
}

function power(body: Buffer) {
  const zip = new AdmZip(body);
  const entries = zip.getEntries().filter((e) => /^\d+\.csv$/iu.test(e.entryName));
  const manifest = zip.getEntry('manifest.csv');
  if (manifest) {
    const listing = csvRecords(manifest.getData().toString(), ['name']);
    if (listing.some((r) => !entries.some((e) => e.entryName === r.name))) throw new Error('Incomplete power archive');
  }
  if (!entries.length || entries.reduce((n, e) => n + e.header.size, 0) > 40_000_000) throw new Error('Invalid power ZIP');
  const rows = entries.flatMap((entry) => tableRows(entry.getData().toString(),
    ['請求號數', '第一次停電時間', '第二次停電時間', '停電範圍']));
  return checkedRows(rows, (row) => {
    if (!row.請求號數?.trim() || !row.停電範圍?.trim()) throw new Error('Incomplete power record');
    const notices: Notice[] = [];
    const second = row.第二次停電時間.trim();
    for (const when of [row.第一次停電時間.trim(), ...(!second || second === '無' ? [] : [second])]) {
      const [from, to] = when.split(/[~～]/u).map((s) => s.trim());
      if (!to) throw new Error('Missing power outage time');
      const start = timestamp(from);
      const date = start.slice(0, 10);
      const day = to < start.slice(11) ? addDays(date, 1) : date;
      const end = timestamp(to.length === 5 ? `${day} ${to}` : to);
      if (end < start) throw new Error('Invalid power outage duration');
      notices.push({
        provider: 'power', id: row.請求號數, area: row.停電範圍, start, end,
        reason: row.工作概述, status: state(row.停電狀態 ?? row.工作概述 ?? ''),
      });
    }
    return notices;
  });
}

const taiwan = source('tw-water-v2', '台灣自來水公司－停水及降壓',
  'https://web.water.gov.tw/wateroffapi/openData/export/json', 'https://web.water.gov.tw/wateroffmap/map',
  water, 2 * MINUTE, 30 * MINUTE);
const taipei = source('tw-taipei-water-v3', '臺北自來水事業處－停水',
  'https://webs.water.gov.taipei/apps/outage.asmx/outageOpenData', 'https://webs.water.gov.taipei/wateroff/xowb/',
  taipeiWater, 2 * MINUTE, 30 * MINUTE);
const electricity = source('tw-power-v2', '台灣電力公司－計畫性工作停電',
  'https://service.taipower.com.tw/data/opendata/apply/file/d077004/001.zip', 'https://service.taipower.com.tw/nds/ndsWeb/ndft112.aspx',
  power, 2 * MINUTE, 30 * MINUTE);

function underWay(notice: Notice, minute: string): boolean {
  if (notice.start > minute) return false;
  if (!notice.daily_hours) return true;
  const [from, to] = notice.daily_hours.split('~');
  const now = minute.slice(11);
  return from < to ? from <= now && now < to : from <= now || now < to;
}

export async function outages(store: DatasetStore, place: string, kind: string, date?: string) {
  if (!place || !['all', 'water', 'power'].includes(kind) || (date !== undefined && !isIsoDate(date))) {
    throw new Error('Provide place, kind all/water/power and optional YYYY-MM-DD date');
  }
  const location = resolvePlace(place);
  if (location.ambiguous) return empty('ambiguous_place', location.ambiguous);
  const needsTaipei = !location.city || ['臺北市', '新北市'].includes(location.city);
  const datasets = [
    ...(kind === 'water' ? [] : [electricity]),
    ...(kind === 'power' ? [] : needsTaipei ? [taiwan, taipei] : [taiwan]),
  ];
  const { values, ...notes } = await collect(store, datasets);
  const minute = taipeiMinute(store.now());
  const covered: Notice[] = [];
  const candidates: { notice: Notice; priority: number }[] = [];
  const street = location.rest.match(/^.*?(?:大道|路|街)/u)?.[0];
  const reduced_pressure: (Notice & { match: string })[] = [];
  let total = 0;
  for (const n of values.flatMap((v) => v.rows).sort((a, b) => a.start.localeCompare(b.start))) {
    if (date ? n.start.slice(0, 10) > date || n.end.slice(0, 10) < date : n.end <= minute) continue;
    const match = matchArea(location, n.area, n.city, n.district);
    if (!match) continue;
    total++;
    const ended = n.end <= minute;
    const byNow = ended ? 'scheduled_end_passed' : underWay(n, minute) ? 'under_way_by_its_schedule' : 'scheduled';
    const notice = { ...n, status: n.status === 'scheduled' ? byNow : n.status };
    if (n.pressure) {
      if (reduced_pressure.length < 5) reduced_pressure.push({ ...notice, match });
      continue;
    }
    if (match === 'covered') {
      if (covered.length < 10) covered.push(notice);
      continue;
    }
    const priority = !street || fold(n.area).includes(street) ? 0 :
      fold(n.reason ?? '').includes(street) ? 1 : isBoundary(n.area) ? 2 : 3;
    candidates.push({ notice, priority });
  }
  const possible = candidates.sort((a, b) => a.priority - b.priority).slice(0, 10).map((c) => c.notice);
  const unread = notes.unread.map((source) => source.name);
  return {
    ...notes, ...skipped(values),
    ...(unread.length > 0 ? { say: `${unread.join(', ')} could not be read: whether it has notices is unknown. Say it could not be checked and link it; never say it has none.` } : {}),
    status: total ? 'matches' : notes.complete ? 'no_matching_announcement' : 'unknown',
    total, shown: covered.length + possible.length + reduced_pressure.length,
    covered, possible, reduced_pressure,
  };
}
