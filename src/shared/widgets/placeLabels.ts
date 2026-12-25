import { fillTemplate } from '../fillTemplate';
import type { PlaceDay, PlaceOpen, PlaceSort, PlaceWidget } from './place';
import { PLACE_SORTS } from './place';
import { clockText } from './timetable';

type Translate = (key: string) => string;
const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
const DAY_MINUTES = 1_440;

export interface PlaceLabels {
  locale: string;
  ratings: string;
  stars: string;
  open: string;
  openUntil: string;
  openAlways: string;
  shut: string;
  opens: string;
  gone: string;
  today: string;
  todayHours: string;
  tomorrow: string;
  weekdays: string[];
  closedDay: string;
  allDay: string;
  and: string;
  special: string;
  hours: string;
  reviews: string;
  sample: string;
  sorts: Record<PlaceSort, string>;
  reply: string;
  topics: string;
  source: string;
  maps: Record<PlaceWidget['map'], string>;
  website: string;
}

export function buildPlaceLabels(t: Translate): PlaceLabels {
  return {
    locale: t('widget.rate.locale'), ratings: t('widget.place.ratings'), stars: t('widget.place.stars'),
    open: t('widget.place.open'), openUntil: t('widget.place.openUntil'), openAlways: t('widget.place.openAlways'),
    shut: t('widget.place.shut'), opens: t('widget.place.opens'), gone: t('placeCard.permanentlyClosed'),
    today: t('widget.place.today'), todayHours: t('placeCard.today'), tomorrow: t('widget.place.tomorrow'),
    weekdays: WEEKDAYS.map((day) => t(`weatherChart.weekday.${day}`)),
    closedDay: t('widget.place.closedDay'), allDay: t('widget.place.allDay'), and: t('widget.timetable.and'), special: t('widget.place.special'),
    hours: t('widget.place.hours'), reviews: t('widget.place.reviews'), sample: t('widget.place.sample'),
    sorts: Object.fromEntries(PLACE_SORTS.map((sort) => [sort, t(`widget.place.sort.${sort}`)])) as Record<PlaceSort, string>,
    reply: t('widget.place.reply'), topics: t('widget.place.topics'), source: t('widget.place.source'),
    maps: { google: t('placeCard.google'), apple: t('placeCard.apple') }, website: t('placeCard.website'),
  };
}

export const numberText = (n: number, { locale }: PlaceLabels): string => n.toLocaleString(locale);
export const dateText = (day: string): string => day.replaceAll('-', '/');
export const weekdayName = (w: number, labels: PlaceLabels): string => labels.weekdays[w - 1] ?? '';

export function dayHours({ s }: Pick<PlaceDay, 's'>, labels: PlaceLabels): string {
  if (s.length === 0) return labels.closedDay;
  if (s.some(([from, to]) => to - from >= DAY_MINUTES)) return labels.allDay;
  return s.map(([from, to]) => `${clockText(from)}–${to === DAY_MINUTES ? '24:00' : clockText(to % DAY_MINUTES)}`).join(labels.and);
}

export function dayNote({ d, x, o }: PlaceDay, labels: PlaceLabels): string {
  return [x ? labels.special : '', o ?? ''].filter(Boolean).join(' · ') + (d && (x || o) ? ` ${dateText(d.slice(5))}` : '');
}

export function openText({ open, then }: PlaceOpen, labels: PlaceLabels): { state: string; next: string } {
  if (!then) return { state: open ? labels.openAlways : labels.shut, next: '' };
  const time = then.minute === DAY_MINUTES ? '24:00' : clockText(then.minute);
  if (open) return { state: labels.open, next: fillTemplate(labels.openUntil, { time: then.days > 0 ? `${dayName(then, labels)} ${time}` : time }) };
  return { state: labels.shut, next: fillTemplate(labels.opens, { day: dayName(then, labels), time }) };
}

function dayName({ days, w }: { days: number; w: number }, labels: PlaceLabels): string {
  if (days === 0) return labels.today;
  return days === 1 ? labels.tomorrow : weekdayName(w, labels);
}

export function sourceText({ map, r }: PlaceWidget, labels: PlaceLabels): string {
  const day = new Date(r);
  const date = [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((part) => String(part).padStart(2, '0')).join('/');
  return fillTemplate(labels.source, { map: labels.maps[map], date });
}

export const sampleText = (sort: PlaceSort, shown: number, labels: PlaceLabels): string => fillTemplate(labels.sample, { order: labels.sorts[sort], shown });
