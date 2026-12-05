import { load } from 'cheerio';
import { clockMinutes } from '../rail/railTime';
import type { LineStatus, MetroStation } from './metroTypes';
import { trtcLineOf } from './trtcStations';

export const TRTC_TICKET_KINDS = { elderly: '敬老/愛心', child: '臺北市及新北市兒童' } as const;

export const TRTC_PROMOTE_NOTE = '廣慈/奉天宮站通車票價優惠期間之優惠票價';

export interface TrtcFare {
  fare: number;
  elderly: number;
  child: number;
  minutes?: number;
  promote: boolean;
}

export interface TrtcMenuStation extends MetroStation {
  subZh?: string;
  subEn?: string;
}

export interface TrtcRoutePlan {
  fromCode: string;
  toCode: string;
  fare?: number;
  elderly?: number;
  child?: number;
  firstTrain?: string;
  lastTrain?: string;
  minutes?: number;
  departure?: string;
  arrive?: string;
  toward?: string;
}

type Json = Record<string, unknown>;

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function amount(value: unknown): number | undefined {
  const match = /^(\d+)/u.exec(str(value));
  return match ? Number(match[1]) : undefined;
}

function hhmm(value: string): string | undefined {
  return Number.isFinite(clockMinutes(value)) ? value.trim().padStart(5, '0') : undefined;
}

function records(json: unknown): Json[] {
  return Array.isArray(json) ? json.filter((item): item is Json => typeof item === 'object' && item !== null) : [];
}

export function parseMenuline(tw: unknown, en: unknown): TrtcMenuStation[] {
  const english = new Map<string, Json>();
  for (const line of records(en)) for (const s of records(line.LineStations)) english.set(str(s.SID), s);
  const out = new Map<string, TrtcMenuStation>();
  for (const line of records(tw)) {
    for (const s of records(line.LineStations)) {
      const sid = str(s.SID);
      if (!sid || out.has(sid)) continue;
      const codes = (str(s.StationLabelForRoadmap) || str(s.StationLabel)).split(/\s+/u);
      const e = english.get(sid);
      const station: TrtcMenuStation = { network: 'trtc', codes, zh: str(s.StationName), en: str(e?.StationName), lines: codes.map(trtcLineOf), ref: sid };
      const subZh = str(s.StationSubName);
      const subEn = str(e?.StationSubName);
      out.set(sid, { ...station, ...(subZh ? { subZh } : {}), ...(subEn ? { subEn } : {}) });
    }
  }
  if (out.size === 0) throw new Error('Taipei Metro station menu came back empty');
  return [...out.values()];
}

export function parseFareList(json: unknown): Map<string, TrtcFare> {
  const out = new Map<string, TrtcFare>();
  for (const row of records(json)) {
    const sid = str(row.EndSID);
    const fare = amount(row.DeductedFare);
    const concession = amount(row.Discount40);
    if (!sid || out.has(sid) || fare === undefined || concession === undefined) continue;
    const minutes = amount(row.TravelTime);
    out.set(sid, { fare, elderly: concession, child: concession, ...(minutes !== undefined ? { minutes } : {}), promote: row.Promote === true });
  }
  if (out.size === 0) throw new Error('Taipei Metro fare list came back empty');
  return out;
}

export function parseRoutePath(json: unknown): { minutes?: number; route?: string } | null {
  const body = json as Json | null;
  if (!body || !str(body.StartStationName) || !str(body.EndStationName)) return null;
  const minutes = amount(body.TravelTime);
  const route = str(body.Path);
  return { ...(minutes !== undefined ? { minutes } : {}), ...(route ? { route } : {}) };
}

export function parseRoutePlan(html: string): TrtcRoutePlan | null {
  const $ = load(html);
  const heading = $('th').filter((_, el) => $(el).text().trim() === '最小旅行時間').first();
  const block = heading.closest('tr').next('tr');
  const badges = block.find('td.stationlabel img').map((_, el) => str($(el).attr('alt'))).get().filter(Boolean);
  const fromCode = badges[0] ?? str($('#HiddenFieldDeparture').attr('value'));
  const toCode = (badges.length > 1 ? badges.at(-1) : undefined) ?? str($('#HiddenFieldArrival').attr('value'));
  const fare = amount($('#lbMoney').text());
  if (!fromCode || !toCode || fare === undefined) return null;
  const plan: TrtcRoutePlan = { fromCode, toCode, fare };
  const elderly = amount($('#lbDiscountMoney').text());
  const child = amount($('#lbChildrenMoney').text());
  const first = hhmm($('#lbFirstTrainTime').text());
  const last = hhmm($('#lbLastTrainTime').text());
  if (elderly !== undefined) plan.elderly = elderly;
  if (child !== undefined) plan.child = child;
  if (first) plan.firstTrain = first;
  if (last) plan.lastTrain = last;
  const summary = block.find('p').first().text().trim();
  const minutes = amount(/^(\d+)\s*分鐘/u.exec(summary)?.[1]);
  if (minutes !== undefined) plan.minutes = minutes;
  const times = block.find('td.traintime').map((_, el) => $(el).text().trim()).get().map(hhmm);
  const departure = times[0] ?? hhmm(/於\s*(\d{1,2}:\d{2})/u.exec(summary)?.[1] ?? '');
  if (departure) plan.departure = departure;
  const arrive = times.length > 1 ? times.at(-1) : undefined;
  if (arrive) plan.arrive = arrive;
  const toward = block.find('.destname').first().text().trim().replace(/^往/u, '');
  if (toward) plan.toward = toward;
  return plan;
}

function iconState(src: string): boolean | null {
  const state = /realstatus-([a-z]+)\.svg/u.exec(src)?.[1];
  if (state === 'normal') return true;
  if (state === 'delay' || state === 'abnormal' || state === 'close') return false;
  return null;
}

export function parseAbnormal(html: string, source: string): LineStatus[] {
  const $ = load(html);
  const desc = $('.realstatus__desc').first();
  const items = desc.find('li').map((_, el) => $(el).text().trim()).get().filter(Boolean);
  const description = (items.length > 0 ? items.join('\n') : desc.find('.realstatus__text').text()).replace(/[ \t]+/gu, ' ').trim();
  const out: LineStatus[] = [];
  $('.realstatusdetail__item').each((_, el) => {
    const line = $(el).find('.realstatusdetail__line').text().trim();
    const icon = $(el).find('.realstatus__img img').first();
    if (!line) return;
    const normal = iconState(icon.attr('src') ?? '');
    const words = (icon.attr('alt') ?? icon.attr('title') ?? '').trim();
    const text = normal !== true && description && description !== words ? [words, description].filter(Boolean).join('\n') : words;
    out.push({ operator: 'trtc', line, normal, text, source });
  });
  if (out.length === 0) throw new Error('Taipei Metro status page listed no lines');
  return out;
}
