import { fillTemplate } from '../fillTemplate';
import {
  METRO_LINES, METRO_NETWORKS, networkOf, type ComingTrain, type MetroGap, type MetroHeadway, type MetroLine, type MetroNetworkId, type MetroWay, type MetroWidget,
} from './metro';
import { clockText } from './timetable';
import { momentText, OPERATOR_SITES, type TimetableLabels } from './timetableLabels';

type Translate = (key: string) => string;
const NAMED_LINES = ['trtc:BR', 'trtc:R', 'trtc:G', 'trtc:O', 'trtc:BL', 'trtc:Y', 'krtc:R', 'krtc:O'] as const satisfies readonly MetroLine[];
const ROW_GAPS = ['failed', 'part', 'far'] as const satisfies readonly MetroGap[];

export interface MetroLabels {
  title: string;
  lines: Record<MetroLine, string>;
  operators: Record<MetroNetworkId, string>;
  weekdays: TimetableLabels['weekdays'];
  nextDay: string;
  and: string;
  comma: string;
  to: string;
  ring: string;
  bound: string;
  coming: string;
  comingFrom: string;
  live: string;
  over: string;
  first: string;
  last: string;
  headway: { all: string; peak: string; peakHours: string; offPeak: string; late: string };
  range: string;
  rangeAll: string;
  gaps: Record<(typeof ROW_GAPS)[number], string>;
  guess: string;
  today: string;
  readAt: string;
  site: string;
}

export function buildMetroLabels(t: Translate, timetable: TimetableLabels): MetroLabels {
  const { trtc, tymc, danhai, ankeng, krtc, klrt } = timetable.operators;
  const operators: MetroLabels['operators'] = {
    trtc, tymc, danhai, ankeng, sanying: t('widget.metro.operator.sanying'), tmrt: t('widget.metro.operator.tmrt'), krtc, klrt,
  };
  const named = new Set<MetroLine>(NAMED_LINES);
  return {
    title: t('widget.metro.title'), operators,
    lines: Object.fromEntries(METRO_LINES.map((line) => [line, named.has(line) ? t(`widget.metro.line.${line.replace(':', '')}`) : operators[networkOf(line)]])) as MetroLabels['lines'],
    weekdays: timetable.weekdays, nextDay: timetable.nextDay, and: timetable.and, comma: t('widget.timetable.stops.comma'),
    to: t('widget.metro.to'), ring: t('widget.metro.ring'), bound: t('widget.timetable.stops.bound'), coming: t('widget.metro.coming'), comingFrom: t('widget.metro.comingFrom'), live: t('widget.metro.live'),
    over: t('widget.metro.over'), first: t('widget.metro.first'), last: t('widget.metro.last'),
    headway: {
      all: t('widget.metro.headway.all'), peak: t('widget.metro.headway.peak'), peakHours: t('widget.metro.headway.peakHours'),
      offPeak: t('widget.metro.headway.offPeak'), late: t('widget.metro.headway.late'),
    },
    range: timetable.range, rangeAll: timetable.rangeAll,
    gaps: Object.fromEntries(ROW_GAPS.map((gap) => [gap, t(`widget.metro.gap.${gap}`)])) as MetroLabels['gaps'],
    guess: timetable.gaps.guess, today: t('widget.metro.gap.today'), readAt: t('widget.metro.readAt'), site: timetable.site,
  };
}

export const stationText = ({ n }: MetroWidget, labels: MetroLabels): string => [...new Set(n)].join(labels.and);

export function lineText({ l, c, i }: MetroWay, { n }: MetroWidget, labels: MetroLabels): string {
  return [labels.lines[l], c, new Set(n).size > 1 ? n[i] : ''].filter(Boolean).join(' ');
}

export function wayText({ to, ring }: MetroWay, labels: MetroLabels): string {
  const stations = to.join(labels.and);
  return ring === undefined ? fillTemplate(labels.to, { stations }) : fillTemplate(labels.ring, { way: ring, station: stations });
}

export function waysByLine(widget: MetroWidget): { way: MetroWay; index: number }[][] {
  const groups = new Map<string, { way: MetroWay; index: number }[]>();
  widget.w.forEach((way, index) => {
    const key = `${way.i} ${way.l}`;
    groups.set(key, [...(groups.get(key) ?? []), { way, index }]);
  });
  return [...groups.values()];
}

export const trainClock = (minutes: number, labels: MetroLabels, night = false): string => (
  minutes >= 1_440 && !night ? `${labels.nextDay} ${clockText(minutes)}` : clockText(minutes)
);

export function trainNote({ kind, to, live }: ComingTrain, labels: MetroLabels): string {
  return [kind, to === undefined ? undefined : fillTemplate(labels.bound, { station: to }), live ? labels.live : undefined].filter(Boolean).join(' ');
}

export function comingText(trains: readonly ComingTrain[], from: number, asked: number | undefined, labels: MetroLabels): string {
  const night = from >= 1_440;
  const times = trains.map((train) => [trainClock(train.at, labels, night), trainNote(train, labels)].filter(Boolean).join(' ')).join(labels.and);
  return asked !== undefined && asked === from ? fillTemplate(labels.comingFrom, { time: trainClock(asked, labels), times }) : fillTemplate(labels.coming, { times });
}

export function firstLastTexts({ f, e }: MetroWay, labels: MetroLabels): string[] {
  return [
    ...(f === undefined ? [] : [fillTemplate(labels.first, { time: trainClock(f, labels) })]),
    ...(e === undefined ? [] : [fillTemplate(labels.last, { time: trainClock(e, labels) })]),
  ];
}

export function headwayText({ p, o, l, t }: MetroHeadway, { headway, comma, and }: MetroLabels): string {
  const minutes = (value: number): number => Math.round(value);
  if (p === undefined && l === undefined) return fillTemplate(headway.all, { minutes: minutes(o) });
  return [
    ...(p === undefined ? [] : [t ? fillTemplate(headway.peakHours, { hours: t.join(and), minutes: minutes(p) }) : fillTemplate(headway.peak, { minutes: minutes(p) })]),
    fillTemplate(headway.offPeak, { minutes: minutes(o) }),
    ...(l === undefined ? [] : [fillTemplate(headway.late, { minutes: minutes(l) })]),
  ].join(comma);
}

export const gapText = ({ g }: MetroWay, labels: MetroLabels): string | undefined => {
  const gap = ROW_GAPS.find((one) => g?.includes(one));
  return gap && labels.gaps[gap];
};

export const readAtText = ({ r }: MetroWidget, labels: MetroLabels): string => fillTemplate(labels.readAt, { time: momentText(r) });

export function metroNotes(widget: MetroWidget, labels: MetroLabels): string[] {
  const open = (['guess', 'today'] as const).flatMap((gap) => (
    [...new Set(widget.w.filter(({ g }) => g?.includes(gap)).map(({ l }) => networkOf(l)))].map((network) => fillTemplate(labels[gap], { operator: labels.operators[network] }))
  ));
  return [...open, readAtText(widget, labels)];
}

const SITES: Record<MetroNetworkId, string> = {
  ...OPERATOR_SITES, sanying: OPERATOR_SITES.danhai, tmrt: 'https://www.tmrt.com.tw/',
};

export function metroSites({ w }: MetroWidget, labels: MetroLabels): { name: string; url: string }[] {
  const networks = METRO_NETWORKS.filter((network) => w.some(({ l }) => networkOf(l) === network));
  return networks.filter((network, n) => networks.findIndex((one) => SITES[one] === SITES[network]) === n)
    .map((network) => ({ name: fillTemplate(labels.site, { operator: labels.operators[network] }), url: SITES[network] }));
}
