import { storedMcpAccess } from '../../../../../shared/mcpFlowStep';
import { splitSymbols } from '../../../../../shared/flowListTerms';
import { productLinkIn } from '../../../../../shared/pricePage';
import { FOREX_ACTION, paramOf, readEnum, WEATHER_ACTION } from '../../../../../shared/actions';
import { cut, flagged, isHttpUrl, list, middle, num, parts, shortUrl, someOf, t, unset, value, wholeRef } from './core';
import { MAX_HISTORY_YEARS } from '../../../../../shared/lookupDateWindows';
import { DEFAULT_CALENDAR_MINUTES } from '../../../../../shared/calendars';
import { looksLikeId } from './feeds';
import { named } from './web';
import type { SkillInstance } from '../../../../../shared/types';
import type { StepSummary, StepSummaryContext, Summarizer } from './types';

const GMAP_SORTS = new Set(['mixed', 'relevant', 'newest', 'highest', 'lowest']);

function placeName(raw: string): string {
  if (wholeRef(raw)) return raw;
  const name = /\/place\/([^/@?]+)/.exec(raw)?.[1];
  if (name) {
    try {
      return decodeURIComponent(name.replace(/\+/g, ' '));
    } catch {
      return name;
    }
  }
  return shortUrl(raw);
}

const gmapReviews: Summarizer = (step, ctx) => {
  const url = value(step, 'url');
  if (!url) return unset(ctx, 'gmap_reviews', ['url']);
  const sort = GMAP_SORTS.has(value(step, 'sort')) ? value(step, 'sort') : 'mixed';
  const summary = named(step, ctx, placeName(url), parts(
    t(ctx, `flow.summary.gmap.sort.${sort}`),
    t(ctx, 'flow.summary.gmap.count', { count: num(ctx, Number(value(step, 'count') || '100')) }),
  ));
  return !url.includes('{{') && !isHttpUrl(url) ? flagged(summary, 'error', t(ctx, 'flow.summary.gmap.badUrl')) : summary;
};

export function periodName(ctx: StepSummaryContext, raw: string): string {
  if (!raw) return '';
  if (wholeRef(raw)) return raw;
  if (raw === 'ytd') return t(ctx, 'flow.summary.period.ytd');
  const relative = /^(\d+)(d|wk|mo|y)$/.exec(raw);
  if (relative) return t(ctx, `flow.summary.period.${relative[2]}`, { count: relative[1] });
  const span = /^(.+?)\.\.(.+)$/.exec(raw);
  if (span) return t(ctx, 'flow.summary.dateSpan', { from: span[1], to: span[2] });
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return t(ctx, 'flow.summary.period.since', { date: raw });
  return raw;
}

const stock: Summarizer = (step, ctx) => {
  const raw = value(step, 'symbol');
  if (!raw) return unset(ctx, 'stock', ['symbol']);
  const symbols = splitSymbols(raw);
  const period = periodName(ctx, value(step, 'period'));
  const date = value(step, 'date');
  const shown = symbols.length > 3 ? someOf(ctx, symbols, 'symbols', 3) : list(ctx, symbols);
  const second = parts(
    symbols.length > 1 ? t(ctx, 'flow.summary.stock.count', { count: symbols.length }) : undefined,
    date ? t(ctx, 'flow.summary.onDate', { date }) : undefined,
    symbols.length === 1 && !period && !date ? t(ctx, 'flow.summary.stock.live') : undefined,
  );
  return named(step, ctx, parts(shown, period) ?? shown, second);
};

function forexProblem(ctx: StepSummaryContext, code: string, raw: string): string {
  if (code === 'forexCode') return t(ctx, 'flow.summary.forex.badCode');
  if (code === 'forexAmount') return t(ctx, 'flow.skill.forex.amount.error');
  return t(ctx, `flow.error.${code}`, { value: raw, years: String(MAX_HISTORY_YEARS) });
}

const forex: Summarizer = (step, ctx) => {
  const [refused] = FOREX_ACTION.check(step.config);
  const withProblem = (summary: StepSummary): StepSummary => (refused ? flagged(summary, 'error', forexProblem(ctx, refused.code, value(step, refused.key))) : summary);
  const base = step.config.base === undefined ? 'USD' : value(step, 'base');
  const target = value(step, 'target');
  const missing = [...(base ? [] : ['base']), ...(target ? [] : ['target'])];
  if (missing.length > 0) return withProblem(unset(ctx, 'forex', missing, `${base ? base.toUpperCase() : '?'} → ${target ? target.toUpperCase() : '?'}`));
  const amount = Number(value(step, 'amount'));
  const pair = `${base.toUpperCase()} → ${target.toUpperCase()}`;
  const what = value(step, 'amount') && Number.isFinite(amount) ? `${num(ctx, amount, 4)} ${pair}` : pair;
  const period = periodName(ctx, value(step, 'period'));
  const date = value(step, 'date');
  const summary = named(step, ctx, parts(what, period) ?? what, parts(
    date ? t(ctx, 'flow.summary.onDate', { date }) : !period ? t(ctx, 'flow.summary.forex.live') : undefined,
    t(ctx, 'flow.summary.forex.precision', { count: value(step, 'precision') || '4' }),
  ));
  return withProblem(summary);
};

function monthDay(date: string): string {
  const match = /^\d{4}-(\d{2})-(\d{2})$/.exec(date);
  return match ? `${Number(match[1])}/${Number(match[2])}` : date;
}

function weatherWhen(ctx: StepSummaryContext, date: string, hours: string): string {
  const withHours = (day: string): string => (hours ? t(ctx, 'flow.summary.weather.hours', { day, hours }) : day);
  if (!date) return hours ? withHours(t(ctx, 'flow.summary.today')) : t(ctx, 'flow.summary.weather.now');
  if (wholeRef(date)) return withHours(date);
  if (date === 'tomorrow') return withHours(t(ctx, 'flow.summary.tomorrow'));
  const plus = /^\+(\d+)$/.exec(date);
  if (plus) return withHours(t(ctx, 'flow.summary.daysLater', { count: plus[1] }));
  const span = /^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/.exec(date);
  if (span) return withHours(`${monthDay(span[1])}–${monthDay(span[2])}`);
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return withHours(monthDay(date));
  return withHours(date);
}

const weather: Summarizer = (step, ctx) => {
  const location = value(step, 'location');
  if (!location) return unset(ctx, 'weather', ['location']);
  const date = value(step, 'date');
  const hours = value(step, 'hours');
  const shape = hours ? 'hourly' : date ? 'daily' : 'current';
  const summary = named(step, ctx, `${location} · ${weatherWhen(ctx, date, hours)}`, parts(
    t(ctx, `flow.summary.weather.${shape}`),
    readEnum(paramOf('weather', 'units'), step.config.units).value === 'imperial' ? t(ctx, 'flow.summary.weather.imperial') : undefined,
  ));
  const [refused] = WEATHER_ACTION.check({ date, hours });
  if (!refused) return summary;
  return refused.code === 'weatherHours'
    ? flagged(summary, 'error', t(ctx, 'flow.error.weatherHours', { value: hours }))
    : flagged(summary, 'error', t(ctx, 'flow.summary.weather.badDate', { date }));
};

const AIR_SOURCES = new Set(['auto', 'taiwan', 'global']);

const airQuality: Summarizer = (step, ctx) => {
  const location = value(step, 'location');
  if (!location) return unset(ctx, 'air_quality', ['location']);
  const source = AIR_SOURCES.has(value(step, 'source')) ? value(step, 'source') : 'auto';
  return named(step, ctx, location, t(ctx, `flow.summary.air.${source}`));
};

const almanac: Summarizer = (step, ctx) => {
  const date = value(step, 'date');
  const time = value(step, 'time');
  const activity = value(step, 'activity');
  const days = Number(value(step, 'days') || '1');
  const lunar = step.config.lunar === 'true';
  const day = !date ? t(ctx, 'flow.summary.today') : date === 'tomorrow' ? t(ctx, 'flow.summary.tomorrow') : date;
  const when = lunar && date ? t(ctx, 'flow.summary.almanac.lunar', { date }) : day;
  const span = days > 1 ? t(ctx, 'flow.summary.almanac.days', { from: when, count: days }) : when;
  const primary = activity
    ? t(ctx, 'flow.summary.almanac.pick', { activity, when: span })
    : time ? `${when} ${time}` : span;
  const zodiac = value(step, 'zodiac');
  const second = activity
    ? parts(zodiac ? t(ctx, 'flow.summary.almanac.avoid', { signs: zodiac }) : undefined, step.config.weekends === 'true' ? t(ctx, 'flow.summary.almanac.weekends') : undefined)
    : t(ctx, time ? 'flow.summary.almanac.hour' : days > 1 ? 'flow.summary.almanac.list' : 'flow.summary.almanac.day');
  const summary = named(step, ctx, primary, second);
  return time && !/^\d{1,2}:\d{2}$/.test(time) ? flagged(summary, 'error', t(ctx, 'flow.summary.almanac.badTime')) : summary;
};

function invoicePeriod(ctx: StepSummaryContext, raw: string): string {
  if (!raw || raw === 'latest') return t(ctx, 'flow.summary.invoice.latest');
  if (raw === 'all') return t(ctx, 'flow.summary.invoice.all');
  const roc = /^(\d{3})-?(\d{2})$/.exec(raw);
  if (roc) {
    const month = Number(roc[2]);
    const start = month % 2 === 0 ? month - 1 : month;
    return t(ctx, 'flow.summary.invoice.period', { year: roc[1], from: start, to: start + 1 });
  }
  return raw;
}

const twInvoice: Summarizer = (step, ctx) => {
  const numbers = value(step, 'numbers');
  const period = value(step, 'period');
  if (!numbers) return named(step, ctx, t(ctx, 'flow.summary.invoice.winning', { period: invoicePeriod(ctx, period) }));
  if (wholeRef(numbers)) return named(step, ctx, t(ctx, 'flow.summary.invoice.checkRef', { ref: numbers }), period ? invoicePeriod(ctx, period) : undefined);
  const tokens = numbers.split(/[\s,，、]+/).filter(Boolean);
  const summary = named(step, ctx, t(ctx, 'flow.summary.invoice.check', { count: tokens.length }), period ? invoicePeriod(ctx, period) : t(ctx, 'flow.summary.invoice.claimable'));
  const bad = tokens.findIndex((token) => !/^([A-Za-z]{2}-?)?\d{8}$/.test(token) && !/^\d{3}$/.test(token));
  return bad >= 0 ? flagged(summary, 'error', t(ctx, 'flow.summary.invoice.badNumber', { number: bad + 1 })) : summary;
};

const appStore: Summarizer = (step, ctx) => {
  const query = value(step, 'query');
  if (!query) return unset(ctx, 'app_store', ['query']);
  const country = value(step, 'country');
  return named(step, ctx, query, country ? `App Store ${country.toUpperCase()}` : undefined);
};

const priceSearch: Summarizer = (step, ctx) => {
  const query = value(step, 'query');
  if (!query) return unset(ctx, 'price_search', ['query']);
  const link = productLinkIn(query);
  if (link) return named(step, ctx, shortUrl(link), value(step, 'variant') || undefined);
  const min = value(step, 'minPrice');
  const max = value(step, 'maxPrice');
  return named(step, ctx, query, min || max ? `NT${min || '0'}–${max}` : undefined);
};

function calendarWhen(step: SkillInstance, ctx: StepSummaryContext): string {
  switch (value(step, 'range')) {
    case 'tomorrow': return t(ctx, 'flow.summary.tomorrow');
    case 'days': return t(ctx, 'flow.summary.calendar.days', { count: value(step, 'days') || '7' });
    case 'soon': return t(ctx, 'flow.skill.calendar.startsWithin', { count: value(step, 'minutes') || String(DEFAULT_CALENDAR_MINUTES) });
    default: return t(ctx, 'flow.summary.today');
  }
}

const calendar: Summarizer = (step, ctx) => {
  const id = value(step, 'calendar');
  const when = calendarWhen(step, ctx);
  const name = id ? ctx.lookup?.calendarName?.(id) : undefined;
  const shown = !id ? t(ctx, 'flow.summary.calendar.all') : name ?? (looksLikeId(id) ? t(ctx, 'flow.summary.calendar.one') : id);
  const summary = named(step, ctx, `${shown} · ${when}`, t(ctx, 'flow.summary.calendar.max', { count: value(step, 'maxEvents') || '20' }));
  if (id && ctx.lookup?.calendarName && !name) {
    return flagged(summary, 'error', looksLikeId(id) ? t(ctx, 'flow.summary.calendar.goneUnnamed') : t(ctx, 'flow.summary.calendar.gone', { name: id }));
  }
  return summary;
};

const mailFetch: Summarizer = (step, ctx) => {
  const split = (raw: string): string[] => raw.split(/[,，]/).map((part) => part.trim()).filter(Boolean);
  const from = split(value(step, 'from'));
  const keywords = split(value(step, 'keywords'));
  const onlyNew = step.config.onlyNew !== 'false';
  const what = parts(
    from.length > 0 ? t(ctx, 'flow.summary.mail.from', { senders: someOf(ctx, from, 'senders') }) : undefined,
    keywords.length > 0 ? t(ctx, 'flow.summary.contains', { text: list(ctx, keywords) }) : undefined,
  ) ?? t(ctx, onlyNew ? 'flow.summary.mail.allNew' : 'flow.summary.mail.all');
  const summary = named(step, ctx, what, parts(
    onlyNew ? undefined : t(ctx, 'flow.summary.mail.everyTime'),
    value(step, 'account') || t(ctx, 'flow.summary.mail.allBoxes'),
    t(ctx, 'flow.summary.mail.days', { count: value(step, 'days') || '1' }),
    step.config.unreadOnly === 'true' ? t(ctx, 'flow.summary.mail.unread') : undefined,
    step.config.attachmentsOnly === 'true' ? t(ctx, 'flow.summary.mail.attachments') : undefined,
  ));
  const groups = Math.max(1, from.length) * Math.max(1, keywords.length);
  return groups > 12 ? flagged(summary, 'error', t(ctx, 'flow.summary.mail.tooMany')) : summary;
};

function keyArgument(raw: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
    for (const [key, arg] of Object.entries(parsed)) {
      if (typeof arg === 'string' && wholeRef(arg)) return `${key}=${cut(arg, 32)}`;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function argumentsBroken(raw: string): boolean {
  if (!raw) return false;
  const filled = raw.replace(/\{\{[^{}]+\}\}/g, '0');
  try {
    const parsed: unknown = JSON.parse(filled);
    return !parsed || typeof parsed !== 'object' || Array.isArray(parsed);
  } catch {
    return true;
  }
}

const mcp: Summarizer = (step, ctx) => {
  const server = value(step, 'server');
  const tool = value(step, 'tool');
  if (!server) return unset(ctx, 'mcp', ['server']);
  const serverName = ctx.lookup?.mcpServerName?.(server) ?? server;
  if (!tool) return unset(ctx, 'mcp', ['tool'], serverName);
  const toolName = ctx.lookup?.mcpToolTitle?.(server, tool) ?? tool;
  const access = storedMcpAccess(step.config.access);
  const summary = named(step, ctx, `${serverName} · ${middle(toolName, 32)}`, parts(
    access ? t(ctx, `flow.summary.mcp.${access}`) : undefined,
    keyArgument(value(step, 'arguments')),
  ));
  return argumentsBroken(value(step, 'arguments')) ? flagged(summary, 'error', t(ctx, 'flow.summary.mcp.badArguments')) : summary;
};

export const LOOKUP_SUMMARIES = {
  gmap_reviews: gmapReviews, stock, forex, weather, air_quality: airQuality, almanac, tw_invoice: twInvoice, app_store: appStore, price_search: priceSearch,
  calendar, mail_fetch: mailFetch, mcp,
} as const;
