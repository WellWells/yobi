import { localToday } from '../dateSpan';
import { defaultAlmanacView, joinAlmanac, readAlmanac, readAlmanacQuery, readAlmanacView, type AlmanacQuery, type AlmanacView, type AlmanacWidget } from './almanac';
import { defaultInvoiceView, readInvoice, readInvoiceQuery, readInvoiceView, type InvoiceQuery, type InvoiceView, type InvoiceWidget } from './invoice';
import { defaultLawView, joinLaws, readLaw, readLawQuery, readLawView, type LawQuery, type LawView, type LawWidget } from './law';
import { defaultMetroView, readMetro, readMetroQuery, readMetroView, type MetroQuery, type MetroView, type MetroWidget } from './metro';
import { defaultPlaceView, readPlace, readPlaceQuery, readPlaceView, type PlaceQuery, type PlaceView, type PlaceWidget } from './place';
import { defaultRateView, joinRates, readRate, readRateQuery, readRateView, type RateQuery, type RateView, type RateWidget } from './rate';
import { defaultTimetableView, readTimetable, readTimetableQuery, readTimetableView, type TimetableQuery, type TimetableView, type TimetableWidget } from './timetable';

export type TurnWidget = TimetableWidget | MetroWidget | AlmanacWidget | InvoiceWidget | RateWidget | LawWidget | PlaceWidget;
export type ShownWidget =
  | { widget: TimetableWidget; view: TimetableView }
  | { widget: MetroWidget; view: MetroView }
  | { widget: AlmanacWidget; view: AlmanacView }
  | { widget: InvoiceWidget; view: InvoiceView }
  | { widget: RateWidget; view: RateView }
  | { widget: LawWidget; view: LawView }
  | { widget: PlaceWidget; view: PlaceView };
export type ShownOf<W extends TurnWidget> = Extract<ShownWidget, { widget: W }>;
export type WidgetQuery = TimetableQuery | MetroQuery | AlmanacQuery | InvoiceQuery | RateQuery | LawQuery | PlaceQuery;

export type WidgetReply = { ok: true; widget: TurnWidget } | { ok: false; none: true; far?: true } | { ok: false; none?: undefined; error: string };

export const WIDGETS_PER_TURN = 3;
export const WIDGET_MAX_CHARS = 64_000;

export function readWidget(raw: unknown): TurnWidget | null {
  switch ((raw as { k?: unknown } | null)?.k) {
    case 'timetable': return readTimetable(raw);
    case 'metro': return readMetro(raw);
    case 'almanac': return readAlmanac(raw);
    case 'invoice': return readInvoice(raw);
    case 'rate': return readRate(raw);
    case 'law': return readLaw(raw);
    case 'place': return readPlace(raw);
    default: return null;
  }
}

export function readWidgetQuery(raw: unknown): WidgetQuery | null {
  return readTimetableQuery(raw) ?? readMetroQuery(raw) ?? readAlmanacQuery(raw) ?? readInvoiceQuery(raw) ?? readRateQuery(raw) ?? readLawQuery(raw) ?? readPlaceQuery(raw);
}

export function firstShown(widget: TurnWidget): ShownWidget {
  switch (widget.k) {
    case 'timetable': return { widget, view: defaultTimetableView(widget) };
    case 'metro': return { widget, view: defaultMetroView(widget) };
    case 'almanac': return { widget, view: defaultAlmanacView(widget) };
    case 'invoice': return { widget, view: defaultInvoiceView(widget) };
    case 'rate': return { widget, view: defaultRateView(widget) };
    case 'law': return { widget, view: defaultLawView() };
    case 'place': return { widget, view: defaultPlaceView() };
  }
}

export function readShownWidget(raw: unknown, view: unknown): ShownWidget | null {
  const widget = readWidget(raw);
  switch (widget?.k) {
    case undefined: return null;
    case 'timetable': return { widget, view: readTimetableView(view, widget) };
    case 'metro': return { widget, view: readMetroView(view, widget) };
    case 'almanac': return { widget, view: readAlmanacView(view, widget) };
    case 'invoice': return { widget, view: readInvoiceView(view, widget) };
    case 'rate': return { widget, view: readRateView(view, widget) };
    case 'law': return { widget, view: readLawView(view, widget) };
    case 'place': return { widget, view: readPlaceView(view, widget) };
  }
}

export function widgetKey(widget: TurnWidget): string {
  if (widget.k === 'timetable') return `timetable ${widget.n.join('→')} ${widget.q.d} ${widget.q.m} ${widget.q.from.join('+')}→${widget.q.to.join('+')}`;
  if (widget.k === 'metro') return `metro ${widget.q.s.join('+')} ${widget.d}`;
  if (widget.k === 'place') return `place ${widget.link}`;
  return widget.k === 'almanac' ? ['almanac', widget.q.m, ...(widget.h?.w ?? [])].join(' ') : widget.k;
}

const NO_WIDGETS: TurnWidget[] = [];
const readOnce = new WeakMap<object, TurnWidget[]>();

export function widgetsOf(meta: { wg?: unknown }): TurnWidget[] {
  if (!Array.isArray(meta.wg)) return NO_WIDGETS;
  const held = readOnce.get(meta.wg);
  if (held) return held;
  const widgets = meta.wg.slice(0, WIDGETS_PER_TURN).map(readWidget).filter((widget) => widget !== null);
  readOnce.set(meta.wg, widgets);
  return widgets;
}

export function addWidget(widgets: readonly TurnWidget[], widget: TurnWidget, today = localToday(new Date())): TurnWidget[] {
  if (widget.k === 'almanac') {
    for (const [i, one] of widgets.entries()) {
      const joined = one.k === 'almanac' ? joinAlmanac(one, widget, today) : null;
      if (joined) return [...widgets.slice(0, i), joined, ...widgets.slice(i + 1)];
    }
  }
  const at = widgets.findIndex((one) => one.k === widget.k);
  const one = widgets[at];
  const joined = one?.k === 'rate' && widget.k === 'rate' ? joinRates(one, widget) : one?.k === 'law' && widget.k === 'law' ? joinLaws(one, widget) : null;
  if (joined) return [...widgets.slice(0, at), joined, ...widgets.slice(at + 1)];
  const key = widgetKey(widget);
  return [...widgets.filter((one) => widgetKey(one) !== key), widget].slice(-WIDGETS_PER_TURN);
}
