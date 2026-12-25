import { fillTemplate } from '../fillTemplate';
import { commonAmounts, directionOf, moneyText, rateText, rateUnit, type RateItem, type RateView, type RateWidget } from './rate';
import { clockText, taipeiNow } from './timetable';

type Translate = (key: string) => string;

export interface RateLabels {
  title: string;
  locale: string;
  equals: string;
  gives: string;
  quoted: string;
  daily: string;
  note: string;
}

export function buildRateLabels(t: Translate): RateLabels {
  return {
    title: t('widget.rate.title'), locale: t('widget.rate.locale'), equals: t('widget.rate.equals'), gives: t('widget.rate.gives'),
    quoted: t('widget.rate.quoted'), daily: t('widget.rate.daily'), note: t('widget.rate.note'),
  };
}

const namesIn = new Map<string, Intl.DisplayNames>();

export function currencyName(code: string, { locale }: RateLabels): string {
  try {
    if (!namesIn.has(locale)) namesIn.set(locale, new Intl.DisplayNames([locale, 'en'], { type: 'currency' }));
    return namesIn.get(locale)!.of(code) ?? code;
  } catch {
    return code;
  }
}

function equalsText(amount: string, from: string, value: string, to: string, labels: RateLabels): string {
  return fillTemplate(labels.equals, { amount, from: currencyName(from, labels), value, to: currencyName(to, labels) });
}

export function rateLine(widget: RateWidget, view: Pick<RateView, 'i' | 'o'>, labels: RateLabels): string {
  const { from, to, rate } = directionOf(widget, view);
  const unit = rateUnit(rate);
  return equalsText(unit.toLocaleString('en-US'), from, rateText(unit * rate), to, labels);
}

export function itemLine({ b, q, x, a }: RateItem, labels: RateLabels): string {
  const amount = a ?? rateUnit(x);
  return equalsText(amount.toLocaleString('en-US', { maximumFractionDigits: 20 }), b, moneyText(amount * x, q), q, labels);
}

export function otherDate(item: RateItem, open: RateItem, labels: RateLabels, today?: string): string {
  const [one, other] = [item, open].map((which) => quotedText(which, labels, today));
  return one === other ? '' : one;
}

export function commonRows(widget: RateWidget, view: Pick<RateView, 'i' | 'o'>): { amount: number; from: string; to: string }[] {
  const { from, to, rate } = directionOf(widget, view);
  return commonAmounts(from).map((amount) => ({ amount, from: amount.toLocaleString('en-US'), to: moneyText(amount * rate, to) }));
}

export function quotedText({ t, s }: RateItem, labels: RateLabels, today?: string): string {
  const { day, minutes } = taipeiNow(t);
  const date = (day.slice(0, 4) === today?.slice(0, 4) ? day.slice(5) : day).replaceAll('-', '/');
  return fillTemplate(s ? labels.daily : labels.quoted, { time: s ? date : `${date} ${clockText(minutes)}` });
}
