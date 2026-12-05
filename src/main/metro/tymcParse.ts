import { load } from 'cheerio';
import type { CheerioAPI } from 'cheerio';
import { DAY_MINUTES, clockMinutes } from '../rail/railTime';
import type { TicketPrice } from './metroTypes';

export interface TymcRow {
  type: string;
  depart: number;
  arrive: number;
  minutes: number;
}

export interface TymcSearchPage {
  date: string | null;
  horizon: string | null;
  checkDaysAhead: number | null;
  rows: TymcRow[];
  fares: TicketPrice[];
}

const MIDNIGHT_JUMP = 6 * 60;

export function rocDate(text: string): string | null {
  const match = /(\d{2,3})\s*\/\s*(\d{1,2})\s*\/\s*(\d{1,2})/u.exec(text);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]) + 1911, Number(match[2]), Number(match[3])];
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function squash(text: string): string {
  return text.replace(/\s+/gu, '');
}

function priceOf(text: string): number {
  const match = /^([\d,]+)元$/u.exec(squash(text));
  return match ? Number(match[1].replaceAll(',', '')) : Number.NaN;
}

function ticketKind(label: string): string {
  return /^\d+天$/u.test(label) ? `${label}定期票` : label;
}

function parseFares($: CheerioAPI): TicketPrice[] {
  const table = $('table').filter((_, el) => $(el).children('caption').text().includes('票價查詢結果')).first();
  if (table.length === 0) return [];
  const headers = table.find('tr').filter((_, tr) => $(tr).find('th[scope="col"]').length > 0).last()
    .find('th[scope="col"]')
    .filter((_, th) => !/display\s*:\s*none/iu.test($(th).attr('style') ?? ''))
    .map((_, th) => squash($(th).text())).get();
  const cells = table.find('tr').filter((_, tr) => $(tr).children('td').length > 0).first()
    .children('td').map((_, td) => $(td).text()).get();
  if (headers.length !== cells.length) {
    throw new Error(`TYMC fare table has ${headers.length} ticket kinds but ${cells.length} prices`);
  }
  const fares: TicketPrice[] = [];
  headers.forEach((label, i) => {
    const ntd = priceOf(cells[i]);
    if (Number.isFinite(ntd)) fares.push({ kind: ticketKind(label), ntd });
  });
  return fares;
}

function parseRows($: CheerioAPI): TymcRow[] {
  const rows: TymcRow[] = [];
  let offset = 0;
  let last = -1;
  $('#car_time_show tr').each((_, tr) => {
    const cells = $(tr).children('td').map((__, td) => $(td).text().trim()).get();
    if (cells.length < 4) return;
    const depart = clockMinutes(cells[1]);
    const arrive = clockMinutes(cells[2]);
    const minutes = clockMinutes(cells[3]);
    if (!cells[0] || !Number.isFinite(depart) || !Number.isFinite(arrive) || !Number.isFinite(minutes)) return;
    if (depart + offset < last - MIDNIGHT_JUMP) offset += DAY_MINUTES;
    const rolledDepart = depart + offset;
    let rolledArrive = arrive + offset;
    if (rolledArrive < rolledDepart) rolledArrive += DAY_MINUTES;
    last = rolledDepart;
    rows.push({ type: cells[0], depart: rolledDepart, arrive: rolledArrive, minutes });
  });
  return rows;
}

export function parseTymcSearch(html: string): TymcSearchPage {
  const $ = load(html);
  const date = $('li.date').first().text().trim() || null;
  const fares = parseFares($);
  if (!date && fares.length === 0) throw new Error('TYMC timetable search returned the blank form, not a result');
  const bodyText = $('body').text();
  const banner = /時刻表更新至\s*([\d/]+)(?:[^。]*?行前\s*(\d+)\s*天)?/u.exec(bodyText);
  return {
    date,
    horizon: banner ? rocDate(banner[1]) : null,
    checkDaysAhead: banner?.[2] ? Number(banner[2]) : null,
    rows: parseRows($),
    fares,
  };
}

export function parseTymcStationOptions(html: string): { ref: string; label: string }[] {
  const $ = load(html);
  return $('select[name="start_station"] option').map((_, el) => ({
    ref: ($(el).attr('value') ?? '').trim(),
    label: $(el).text().replace(/\s+/gu, ' ').trim(),
  })).get().filter((option) => option.ref !== '');
}

export function parseTymcStatus(html: string): { normal: boolean | null; text: string } {
  const $ = load(html);
  const block = $('.operation').filter((_, el) => $(el).text().includes('營運狀態')).first();
  if (block.length === 0) throw new Error('TYMC homepage has no service status block');
  const text = block.find('span').first().text().replace(/\s+/gu, ' ').trim();
  if (!text) return { normal: null, text: '' };
  return { normal: text.includes('正常營運'), text };
}
