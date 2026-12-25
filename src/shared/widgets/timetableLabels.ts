import { weekdayOf } from '../dateSpan';
import { fillTemplate } from '../fillTemplate';
import {
  clockText, operatorsIn, TIMETABLE_DAYS_AHEAD, TIMETABLE_OPERATORS, taipeiNow,
  viaKey, viaStations, type TimetableFare, type TimetableGap, type TimetableLeg, type TimetableOperator, type TimetableRow, type TimetableWidget, type ViaStation,
} from './timetable';

type Translate = (key: string) => string;
const GAPS = ['failed', 'old', 'partial', 'far', 'oldFares', 'guess'] as const;
const WEEKDAYS = { Sun: 'sun', Mon: 'mon', Tue: 'tue', Wed: 'wed', Thu: 'thu', Fri: 'fri', Sat: 'sat' } as const;

export interface TimetableLabels {
  title: string;
  operators: Record<TimetableOperator, string>;
  and: string;
  weekdays: Record<string, string>;
  nextDay: string;
  until: string;
  departs: string;
  minutes: string;
  hours: string;
  wholeHours: string;
  train: string;
  fare: string;
  range: string;
  rangeAll: string;
  gaps: Record<(typeof GAPS)[number], string>;
  changes: string;
  someChanges: string;
  noFare: string;
  viaOf: string;
  viaOnly: string;
  noArrival: string;
  readAt: string;
  site: string;
  pick: { said: string; leg: string; legOpen: string; then: string };
}

export function buildTimetableLabels(t: Translate): TimetableLabels {
  return {
    title: t('widget.timetable.title'), and: t('widget.timetable.and'),
    operators: Object.fromEntries(TIMETABLE_OPERATORS.map((one) => [one, t(`widget.timetable.operator.${one}`)])) as Record<TimetableOperator, string>,
    weekdays: Object.fromEntries(Object.entries(WEEKDAYS).map(([day, key]) => [day, t(`weatherChart.weekday.${key}`)])),
    nextDay: t('widget.timetable.nextDay'), until: t('widget.timetable.until'), departs: t('widget.timetable.departs'),
    minutes: t('widget.timetable.minutes'), hours: t('widget.timetable.hours'), wholeHours: t('widget.timetable.wholeHours'),
    train: t('widget.timetable.train'), fare: t('widget.timetable.fare'),
    range: t('widget.timetable.range'), rangeAll: t('widget.timetable.rangeAll'),
    gaps: Object.fromEntries(GAPS.map((gap) => [gap, t(`widget.timetable.gap.${gap}`)])) as TimetableLabels['gaps'],
    changes: t('widget.timetable.note.changes'), someChanges: t('widget.timetable.note.someChanges'), noFare: t('widget.timetable.note.noFare'), noArrival: t('widget.timetable.note.noArrival'),
    viaOf: t('widget.timetable.viaOf'), viaOnly: t('widget.timetable.viaOnly'), readAt: t('widget.timetable.readAt'), site: t('widget.timetable.site'),
    pick: { said: t('widget.timetable.pick.said'), leg: t('widget.timetable.pick.leg'), legOpen: t('widget.timetable.pick.legOpen'), then: t('widget.timetable.pick.then') },
  };
}

export const routeText = (widget: TimetableWidget): string => widget.n.join(' → ');
export const titleText = (operators: readonly TimetableOperator[], labels: TimetableLabels): string => (
  fillTemplate(labels.title, { operators: operators.map((one) => labels.operators[one]).join(labels.and) })
);

export function dayText(day: string, labels: Pick<TimetableLabels, 'weekdays'>, today?: string): string {
  const date = day.slice(0, 4) === today?.slice(0, 4) ? day.slice(5) : day;
  return `${date.replaceAll('-', '/')} ${labels.weekdays[weekdayOf(day)]}`;
}

export function momentText(at: number): string {
  const { day, minutes } = taipeiNow(at);
  return `${day.slice(5).replace('-', '/')} ${clockText(minutes)}`;
}

export function rideTimes({ d, a }: Pick<TimetableRow, 'd' | 'a'>): { from: string; to: string | null; after: 'both' | 'arrival' | null } {
  return { from: clockText(d), to: a === null ? null : clockText(a), after: d >= 1_440 ? 'both' : a !== null && a >= 1_440 ? 'arrival' : null };
}

export function spanText(minutes: number, labels: TimetableLabels): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return fillTemplate(h === 0 ? labels.minutes : m === 0 ? labels.wholeHours : labels.hours, { h, m });
}

export const rideText = ({ d, a }: Pick<TimetableRow, 'd' | 'a'>, labels: TimetableLabels): string => (a === null ? '' : spanText(a - d, labels));

export const trainText = ({ o, n }: Pick<TimetableLeg, 'o' | 'n'>, labels: TimetableLabels): string => (
  n ? fillTemplate(labels.train, { operator: labels.operators[o], number: n }) : labels.operators[o]
);

export const classText = ({ o, y }: Pick<TimetableLeg, 'o' | 'y'>): string => (o === 'thsr' ? '' : y);

export const legsOf = (row: TimetableRow): Pick<TimetableLeg, 'o' | 'n' | 'y'>[] => row.x ?? [row];

export const amountText = (amount: number, labels: TimetableLabels): string => fillTemplate(labels.fare, { amount: amount.toLocaleString('en-US') });

export function fareOf(row: TimetableRow, widget: TimetableWidget): TimetableFare | null | undefined {
  if (row.x) return undefined;
  return row.p === undefined ? null : widget.e[row.p];
}

const samePlace = (a: string, b: string): boolean => a.replaceAll('台', '臺') === b.replaceAll('台', '臺');

export function otherStations(row: TimetableRow, widget: TimetableWidget): string | null {
  const [from, to] = [widget.s[row.f], widget.s[row.t]];
  return samePlace(from, widget.n[0]) && samePlace(to, widget.n[1]) ? null : `${from} → ${to}`;
}

export function viaName({ o, name }: ViaStation, among: readonly ViaStation[], labels: TimetableLabels): string {
  const two = among.some((one) => one.o !== o && samePlace(one.name, name));
  return two ? fillTemplate(labels.viaOf, { station: name, operator: labels.operators[o] }) : name;
}

export function viaText(widget: TimetableWidget, via: string | undefined, labels: TimetableLabels): string {
  const among = viaStations(widget);
  const one = among.find((station) => viaKey(station) === via);
  return one ? fillTemplate(labels.viaOnly, { station: viaName(one, among, labels) }) : '';
}

export function changeOf([first, second]: readonly TimetableLeg[], widget: TimetableWidget): { from: string; to: string | null; wait: number } {
  const [from, to] = [widget.s[first.t], widget.s[second.f]];
  return { from, to: samePlace(from, to) ? null : to, wait: second.d - first.a };
}

export function rangeText(from: number, shown: number, total: number, labels: Pick<TimetableLabels, 'range' | 'rangeAll'>): string {
  return fillTemplate(shown >= total ? labels.rangeAll : labels.range, { from: from + 1, to: from + shown, total });
}

export function gapTexts(widget: TimetableWidget, labels: TimetableLabels): string[] {
  return (widget.g ?? []).flatMap(({ o, g, at }: TimetableGap) => {
    if (g === 'fares') return [];
    return [fillTemplate(labels.gaps[g], {
      operator: labels.operators[o], time: at === undefined ? '' : momentText(at), days: TIMETABLE_DAYS_AHEAD[o === 'thsr' || o === 'tra' ? o : 'metro'],
    })];
  });
}

export function sharedRemark({ w }: TimetableWidget): string | undefined {
  return w.every((row) => row.h === w[0].h) ? w[0].h : undefined;
}

export function noteTexts(widget: TimetableWidget, page: readonly TimetableRow[], labels: TimetableLabels): string[] {
  const { w, r } = widget;
  const remark = sharedRemark(widget);
  const silent = w.find((row) => row.a === null);
  return [
    ...(remark ? [remark] : []),
    ...(w.some((row) => row.x) ? [w.every((row) => row.x) ? labels.changes : labels.someChanges] : []),
    ...(silent ? [fillTemplate(labels.noArrival, { operator: labels.operators[silent.o] })] : []),
    ...(page.some((row) => fareOf(row, widget) === null) ? [labels.noFare] : []),
    fillTemplate(labels.readAt, { time: momentText(r) }),
  ];
}

export const OPERATOR_SITES: Record<TimetableOperator, string> = {
  thsr: 'https://www.thsrc.com.tw/ArticleContent/a3b630bb-1066-4352-a1ef-58c7b4e8ef7c',
  tra: 'https://tip.railway.gov.tw/tra-tip-web/tip/tip001/tip112/gobytime',
  trtc: 'https://www.metro.taipei/',
  tymc: 'https://www.tymetro.com.tw/tymetro-new/tw/_pages/travel-guide/timetable-search.php',
  krtc: 'https://www.krtc.com.tw/', klrt: 'https://www.krtc.com.tw/',
  danhai: 'https://www.ntmetro.com.tw/', ankeng: 'https://www.ntmetro.com.tw/',
};

export function timetableSites(widget: TimetableWidget, labels: TimetableLabels): { name: string; url: string }[] {
  const listed = new Set([...operatorsIn(widget), ...(widget.g ?? []).map((gap) => gap.o)]);
  return TIMETABLE_OPERATORS.filter((one) => listed.has(one)).map((one) => ({ name: fillTemplate(labels.site, { operator: labels.operators[one] }), url: OPERATOR_SITES[one] }));
}

function pickedClock(minutes: number, labels: TimetableLabels): string {
  return minutes >= 1_440 ? `${labels.nextDay} ${clockText(minutes)}` : clockText(minutes);
}

export function pickedTrainText(row: TimetableRow, widget: TimetableWidget, labels: TimetableLabels): string {
  const legs = (row.x ?? [row]).map((leg) => {
    const train = [trainText(leg, labels), classText(leg)].filter(Boolean).join(' ');
    const at = { train, from: widget.s[leg.f] ?? '', depart: pickedClock(leg.d, labels), to: widget.s[leg.t] ?? '' };
    return leg.a === null ? fillTemplate(labels.pick.legOpen, at) : fillTemplate(labels.pick.leg, { ...at, arrive: pickedClock(leg.a, labels) });
  });
  return fillTemplate(labels.pick.said, { day: dayText(widget.q.d, labels), trip: legs.join(labels.pick.then) });
}
