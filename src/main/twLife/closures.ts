import { load } from 'cheerio';
import type { DatasetStore } from '../twData/datasetStore';
import { collect, empty, MINUTE, source } from './lifeSources';
import { fold, resolvePlace } from './places';
import { calendarKnown, isOffDay, isWeekdayHoliday } from '../metro/taiwanCalendar';
import { addDays, taipeiClock } from '../rail/railTime';

export function parseClosures(body: Buffer) {
  const $ = load(body.toString());
  const updated = $('.Content_Updata').text().match(/\d{4}\/\d{2}\/\d{2}\s+\d\d:\d\d(?::\d\d)?/u)?.[0];
  if (!updated) throw new Error('Missing bulletin timestamp');
  const rows: { city: string; notice: string }[] = [];
  let single: string | undefined;
  $('#Table br').replaceWith('\n');
  for (const tr of $('#Table tr').toArray()) {
    const cells = $(tr).children('td');
    const city = cells.filter('[headers~="city_Name"]');
    if (!city.length) continue;
    if (cells.length === 1 && Number(city.attr('colspan')) >= 2) {
      single = city.text().trim();
      continue;
    }
    const notice = cells.not(city).text().trim();
    if (!city.text().trim() || !notice) throw new Error('Incomplete announcement');
    rows.push({ city: city.text().trim(), notice });
  }
  if (!rows.length && !single) throw new Error('Missing announcement table');
  return { updated_at: updated.replaceAll('/', '-'), rows, single };
}

const BULLETIN = 'https://www.dgpa.gov.tw/typh/daily/nds.html';
const bulletin = source('tw-closures', '行政院人事行政總處－天然災害停止上班及上課情形',
  BULLETIN, BULLETIN, parseClosures, 30_000, 5 * MINUTE, (v) => v.updated_at);

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function officeDay(date: string) {
  const day = isWeekdayHoliday(date) ? 'public holiday (or its make-up day off): government offices and schools are closed'
    : isOffDay(date) ? 'weekend'
    : calendarKnown(date) ? 'ordinary workday'
    : 'a weekday; whether it is a public holiday is not known here';
  return { date, weekday: WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()], day };
}

function officeCalendar(now: number) {
  const { date } = taipeiClock(new Date(now));
  return { today: officeDay(date), tomorrow: officeDay(addDays(date, 1)), source: '行政院人事行政總處 政府行政機關辦公日曆表; shift workers and some companies differ' };
}

export async function closures(store: DatasetStore, place: string) {
  const { city, ambiguous } = resolvePlace(place);
  if (ambiguous) return empty('ambiguous_place', ambiguous);
  const { values: [report], ...notes } = await collect(store, [bulletin]);
  if (!report) {
    return {
      ...empty('unknown'), ...notes, office_calendar: officeCalendar(store.now()),
      say: 'The disaster bulletin could not be read: say that this part was not checked. office_calendar holds all the same: say a public holiday or weekend first.',
    };
  }
  const rows = report.rows.filter((r) => !place || fold(r.city).includes(fold(city ?? place)));
  return {
    ...notes, status: report.rows.length ? (rows.length ? 'announcements' : 'no_matching_row') : 'no_county_rows',
    ...(rows.length === 0 ? { say: 'Only say that no suspension had been announced when the bulletin was updated. It does not say tomorrow is a normal day: cities may still announce, usually the evening before, and whether offices are open at all is in office_calendar: a public holiday there is what the user needs to hear first.' } : {}),
    updated_at: report.updated_at, notice: report.single, total: rows.length, shown: Math.min(30, rows.length),
    rows: rows.slice(0, 30),
    office_calendar: officeCalendar(store.now()),
  };
}
