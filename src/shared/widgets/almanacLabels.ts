import { addDays, weekdayOf } from '../dateSpan';
import { fillTemplate } from '../fillTemplate';
import { gridStart, type AlmanacCell, type AlmanacEntry, type AlmanacWidget } from './almanac';

type Translate = (key: string) => string;

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
const DETAILS = ['officerMansion', 'joyGod', 'wealthGod', 'nayin', 'luckyGods', 'unluckyGods', 'pengzu', 'fetusGod'] as const;

export interface AlmanacLabels {
  title: string;
  columns: string[];
  weekdays: string[];
  months: string[];
  month: string;
  day: string;
  date: string;
  lunar: string;
  picked: string;
  pillars: string;
  term: string;
  good: string;
  bad: string;
  yi: string;
  ji: string;
  hours: string;
  clash: string;
  evil: string;
  clashSign: string;
  evilSide: string;
  details: Record<typeof DETAILS[number], string>;
  none: string;
  allElse: string;
  nothingGood: string;
  onlyListed: string;
  off: string;
  work: string;
  offName: string;
  workName: string;
  unknownYear: string;
  officeCalendar: string;
  basis: string;
  found: string;
  lookedUp: string;
  and: string;
}

export function buildAlmanacLabels(t: Translate): AlmanacLabels {
  return {
    title: t('widget.almanac.title'),
    columns: WEEKDAYS.map((day) => t(`widget.almanac.column.${day}`)), weekdays: WEEKDAYS.map((day) => t(`weatherChart.weekday.${day}`)),
    months: Array.from({ length: 12 }, (_, i) => t(`flow.trigger.schedule.month.${i + 1}`)),
    month: t('widget.almanac.month'), day: t('widget.almanac.day'), date: t('widget.almanac.date'), lunar: t('widget.almanac.lunar'), picked: t('widget.almanac.picked'), pillars: t('widget.almanac.pillars'),
    term: t('almanac.termDay'), good: t('widget.almanac.type.good'), bad: t('widget.almanac.type.bad'),
    yi: t('almanac.label.yi'), ji: t('almanac.label.ji'), hours: t('almanac.label.goodHours'), clash: t('almanac.label.clash'), evil: t('almanac.label.evilDirection'),
    clashSign: t('widget.almanac.clashSign'), evilSide: t('widget.almanac.evilSide'),
    details: Object.fromEntries(DETAILS.map((key) => [key, t(`almanac.label.${key}`)])) as AlmanacLabels['details'],
    none: t('almanac.none'), allElse: t('widget.almanac.allElse'), nothingGood: t('widget.almanac.nothingGood'), onlyListed: t('widget.almanac.onlyListed'),
    off: t('widget.almanac.mark.off'), work: t('widget.almanac.mark.work'), offName: t('widget.almanac.mark.offName'), workName: t('widget.almanac.mark.workName'),
    unknownYear: t('widget.almanac.unknownYear'), officeCalendar: t('widget.almanac.officeCalendar'), basis: t('widget.almanac.basis'),
    found: t('widget.almanac.found'), lookedUp: t('widget.almanac.lookedUp'), and: t('widget.almanac.and'),
  };
}

const weekdayIndex = (date: string): number => new Date(`${date}T00:00:00Z`).getUTCDay();

function dateParts(date: string, labels: AlmanacLabels): Record<'year' | 'month' | 'day' | 'weekday', string | number> {
  const [year, month, day] = date.split('-').map(Number);
  return { year, month: labels.months[month - 1], day, weekday: labels.weekdays[weekdayIndex(date)] };
}

export const monthText = (month: string, labels: AlmanacLabels): string => fillTemplate(labels.month, dateParts(`${month}-01`, labels));
export const dayText = (date: string, labels: AlmanacLabels): string => fillTemplate(labels.day, dateParts(date, labels));
export const dateText = (date: string, labels: AlmanacLabels): string => fillTemplate(labels.date, dateParts(date, labels));

export interface GridDay extends AlmanacCell {
  date: string;
  inMonth: boolean;
  rest: boolean;
  ringed: boolean;
}

export function gridWeeks(widget: AlmanacWidget, found: readonly string[] = widget.h?.d ?? []): GridDay[][] {
  const start = gridStart(widget.q.m);
  const ringed = new Set(found);
  const days = widget.c.map((cell, i): GridDay => {
    const date = addDays(start, i);
    const weekend = ['Sun', 'Sat'].includes(weekdayOf(date));
    return { ...cell, date, inMonth: date.startsWith(widget.q.m), rest: cell.o ? cell.o === 'off' : weekend, ringed: ringed.has(date) };
  });
  return Array.from({ length: days.length / 7 }, (_, week) => days.slice(week * 7, week * 7 + 7));
}

export interface AlmanacDayText {
  lunar: string;
  pillars: string;
  term: string;
  festival: string;
  type: string;
  isGood: boolean;
  yi: string[];
  ji: string[];
  jiNone: string;
  wholeDay: string | null;
  clash: string;
  evil: string;
  hours: { name: string; clock: string }[];
  details: { label: string; text: string }[];
}

const NOTHING_GOOD = new Set(['諸事不宜', '诸事不宜']);
const ONLY_LISTED = new Set(['餘事勿取', '馀事勿取']);
const isActivity = (name: string): boolean => !NOTHING_GOOD.has(name) && !ONLY_LISTED.has(name);
const clock = (hour: string): string => `${hour.padStart(2, '0')}:00`;

export function dayTexts(entry: AlmanacEntry, labels: AlmanacLabels): AlmanacDayText {
  const listed = [...entry.yi, ...entry.ji];
  const wholeDay = listed.some((name) => NOTHING_GOOD.has(name)) ? labels.nothingGood : listed.some((name) => ONLY_LISTED.has(name)) ? labels.onlyListed : null;
  const isGood = entry.type.startsWith('黃') || entry.type.startsWith('黄');
  const [, branch = entry.clash, zodiac = ''] = /^(.)（(.)）$/u.exec(entry.clash) ?? [];
  const join = (names: readonly string[]): string => names.join('、') || labels.none;
  const details: Record<typeof DETAILS[number], string> = {
    officerMansion: `${entry.officer} · ${entry.mansion}`, joyGod: entry.joy, wealthGod: entry.wealth, nayin: entry.nayin,
    luckyGods: join(entry.lucky), unluckyGods: join(entry.unlucky), pengzu: entry.pengzu.join('；'), fetusGod: entry.fetus,
  };
  return {
    lunar: fillTemplate(labels.lunar, { lunar: entry.lunar }),
    pillars: fillTemplate(labels.pillars, { year: entry.year, zodiac: entry.zodiac, month: entry.month, day: entry.day }),
    term: fillTemplate(labels.term, { term: entry.term, n: entry.termDay }),
    festival: entry.festival, type: fillTemplate(isGood ? labels.good : labels.bad, { god: entry.duty }), isGood,
    yi: entry.yi.filter(isActivity), ji: entry.ji.filter(isActivity), jiNone: wholeDay ? labels.allElse : labels.none, wholeDay,
    clash: fillTemplate(labels.clashSign, { branch, zodiac }), evil: fillTemplate(labels.evilSide, { direction: entry.evil }),
    hours: entry.hours.map((hour) => {
      const [, name = hour, from = '', to = ''] = /^(.) \((\d+)-(\d+)\)$/u.exec(hour) ?? [];
      return { name, clock: from && `${clock(from)}–${clock(to)}` };
    }),
    details: DETAILS.map((key) => ({ label: labels.details[key], text: details[key] })),
  };
}

export function foundText({ d, w }: NonNullable<AlmanacWidget['h']>, labels: AlmanacLabels): string {
  return w.length > 0 ? fillTemplate(labels.found, { what: w.join(labels.and), count: d.length }) : fillTemplate(labels.lookedUp, { count: d.length });
}

export function almanacNotes(widget: AlmanacWidget, labels: AlmanacLabels): string[] {
  return [
    ...(widget.u ? [fillTemplate(labels.unknownYear, { year: Number(widget.q.m.slice(0, 4)) })] : widget.c.some(({ o }) => o) ? [labels.officeCalendar] : []),
    labels.basis,
  ];
}

export function pickedDayText(date: string, entry: AlmanacEntry, labels: AlmanacLabels): string {
  return fillTemplate(labels.picked, { date: dateText(date, labels), lunar: fillTemplate(labels.lunar, { lunar: entry.lunar }) });
}
