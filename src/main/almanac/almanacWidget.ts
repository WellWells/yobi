import { CALENDAR_EXCEPTIONS, calendarKnown } from '../metro/taiwanCalendar';
import { ALMANAC_CELLS, gridStart, readAlmanacQuery, type AlmanacCell, type AlmanacEntry, type AlmanacWidget } from '../../shared/widgets/almanac';
import { almanacDays, type AlmanacDay, type AlmanacScript } from './almanac';

const shortFestival = (name: string): string => name.replace(/^(?!龍頭|龙头)(..)[節节]$/u, '$1');

function cellOf(day: AlmanacDay): AlmanacCell {
  const lunarDay = day.lunar.slice(-2);
  const office = CALENDAR_EXCEPTIONS[day.date];
  const told: AlmanacCell = day.festival ? { t: shortFestival(day.festival), g: 'festival' }
    : day.solarTermDay === 1 ? { t: day.solarTerm, g: 'term' }
      : lunarDay === '初一' ? { t: day.lunar.slice(0, -2), g: 'month' }
        : { t: lunarDay };
  return { ...told, ...(office ? { o: office } : {}) };
}

const entryOf = (day: AlmanacDay): AlmanacEntry => ({
  lunar: day.lunar, year: day.lunarYear, zodiac: day.zodiac, month: day.monthPillar, day: day.dayPillar,
  term: day.solarTerm, termDay: day.solarTermDay, festival: day.festival, type: day.dayType, duty: day.dutyGod,
  yi: day.yi, ji: day.ji, hours: day.goodHours, clash: day.clash, evil: day.evilDirection, officer: day.officer, mansion: day.mansion,
  joy: day.joyGod, wealth: day.wealthGod, nayin: day.nayin, lucky: day.luckyGods, unlucky: day.unluckyGods, pengzu: day.pengzu, fetus: day.fetusGod,
});

export async function almanacWidget(open: string, script: AlmanacScript, held: 'month' | readonly string[] = [], found?: AlmanacWidget['h']): Promise<AlmanacWidget | null> {
  const q = readAlmanacQuery({ k: 'almanac', m: open.slice(0, 7), s: script });
  if (!q) return null;
  const [year, month, day] = gridStart(q.m).split('-').map(Number);
  const days = await almanacDays({ year, month, day }, ALMANAC_CELLS, script);
  const kept = days.filter(({ date }) => date.startsWith(q.m) && (held === 'month' || date === open || held.includes(date)));
  return {
    k: 'almanac', v: 1, q, d: open, c: days.map(cellOf), e: Object.fromEntries(kept.map((one) => [one.date, entryOf(one)])),
    ...(found ? { h: found } : {}), ...(calendarKnown(open) ? {} : { u: 1 as const }),
  };
}
