import { AGENT_ASK_TOOL, AGENT_NOTE_TOOL, type AgentRunState } from '../../shared/types';
import {
  addStockChart, chartKind, codeOf, lastDayOf, namesStock, stockDays, STOCK_CHARTS_PER_TURN, stockMove, daysInRange, type TurnStockChart,
} from '../../shared/stockChart';
import { addWeatherChart, WEATHER_CHARTS_PER_TURN, type TurnWeatherChart } from '../../shared/weatherChart';
import { lawCited, lawThatFits } from '../legalResearch/citedArticles';
import type { MetroWidget } from '../../shared/widgets/metro';
import { RATES_MAX, type RateWidget } from '../../shared/widgets/rate';
import { quotesWinningNumber, type InvoiceWidget } from '../../shared/widgets/invoice';
import { taipeiNow, type TimetableWidget } from '../../shared/widgets/timetable';
import { addWidget, readWidget, WIDGET_MAX_CHARS, widgetKey, type TurnWidget } from '../../shared/widgets/turnWidgets';
import { sendLog } from '../helpers';
import { t } from '../i18n';
import { namesMetroStation } from '../metro/metroNames';
import type { RailNode } from '../rail/railTypes';
import { changeOptions } from '../rail/router';
import { twDataStore } from '../twData/twDataStore';
import { findSecurities, type Security } from '../twStock/stockLookup';
import { askerLocale, askerStrings } from '../askerLanguage';

interface ChartKeeper {
  onStockChart: (chart: TurnStockChart) => void;
  onWeatherChart: (chart: TurnWeatherChart) => void;
  onWidget: (widget: TurnWidget) => void;
}

export function chartKeeper(state: AgentRunState): ChartKeeper {
  return {
    onStockChart: (chart) => { state.stockCharts = addStockChart(state.stockCharts ?? [], chart); },
    onWeatherChart: (chart) => { state.weatherCharts = addWeatherChart(state.weatherCharts ?? [], chart); },
    onWidget: (widget) => { state.widgets = addWidget(state.widgets ?? [], widget); },
  };
}

const NAME_WAIT_MS = 3_000;

async function officialNames(codes: readonly string[]): Promise<Map<string, Security> | null> {
  if (codes.length === 0) return new Map();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), NAME_WAIT_MS); });
  const lookup = await Promise.race([findSecurities(twDataStore(), codes).catch(() => null), late]);
  clearTimeout(timer);
  return lookup && new Map(lookup.found.map((one) => [one.code, one]));
}

const TAIWAN_INDEX = '^TWII';
const INDEX_WORDS: Record<string, RegExp> = {
  [TAIWAN_INDEX]: /加權|加权|台股指數|台股指数|taiex/iu, '^GSPC': /標普|标普|s&p/iu, '^DJI': /道瓊|道琼|dow jones/iu,
  '^IXIC': /那斯達克|納斯達克|纳斯达克|nasdaq/iu, '^SOX': /費半|费半|費城半導體|费城半导体|philadelphia semi/iu,
  '^N225': /日經|日经|nikkei/iu, '^HSI': /恆生|恒生|hang seng/iu, '^VIX': /vix|恐慌指數|恐慌指数/iu,
};
const SET_AGAINST = /比|跟|和|與|与|贏|赢|輸|输|落後|落后|\bvs\b|against|than|beat|outperform|relative/iu;
const MARKET_WORDS = /大盤|大盘|加權|加权|指數|指数|taiex|\bindex\b|\bthe market\b/iu;

const CURRENCY_NAMES = ['zh-TW', 'zh-CN', 'en'].map((locale) => new Intl.DisplayNames([locale], { type: 'currency' }));
const CURRENCY_WORDS: Record<string, string[]> = { TWD: ['台幣', '臺幣', '台币'], USD: ['美金'], JPY: ['日幣', '日币', '日元'] };
const currenciesNamed = (chart: TurnStockChart, text: string): number => pairNamed([chart.s.slice(0, 3), chart.s.slice(3, 6)], text);
function pairNamed(pair: readonly string[], text: string): number {
  const named = pair.filter((code) => new RegExp(`(?<![A-Za-z])${code}`, 'i').test(text)
    || [...CURRENCY_NAMES.map((names) => names.of(code) ?? code), ...(CURRENCY_WORDS[code] ?? [])].some((name) => text.includes(name)));
  return named.length === 1 && named[0] === 'TWD' ? 0 : named.length;
}

const SHARE_WORDS: Record<string, RegExp> = {
  AAPL: /蘋果|苹果/u, NVDA: /輝達|英偉達|英伟达/u, TSLA: /特斯拉/u, MSFT: /微軟|微软/u, GOOGL: /谷歌|google/iu, GOOG: /谷歌|google/iu,
  AMZN: /亞馬遜|亚马逊/u, META: /臉書|脸书|facebook/iu, AMD: /超微|超威/u, INTC: /英特爾|英特尔/u, AVGO: /博通/u, QCOM: /高通/u, MU: /美光/u,
  NFLX: /網飛|奈飛|奈飞/u, ASML: /艾司摩爾|阿斯麥|阿斯麦/u, TSM: /台積電|台积电/u, SMCI: /美超微/u, ARM: /安謀|安谋/u,
};

const LEGAL_FORM = /[,\s]+(?:inc|incorporated|corp|corporation|co|company|ltd|limited|plc|n\.?v|s\.?a|ag|se|holdings?|group|class [a-c]|trust)\.?(?=$|[,\s])/giu;

function names(chart: TurnStockChart, text: string, official: Map<string, Security> | null): boolean {
  const kind = chartKind(chart.s);
  if (kind === 'taiwan') {
    const security = official?.get(codeOf(chart));
    return namesStock(chart, text, [security?.name ?? '', security?.englishName ?? '']);
  }
  if (kind === 'currency') return currenciesNamed(chart, text) > 0;
  const code = chart.s.replace(/^\^/, '').replace(/[.-]/g, '\\$&');
  if (new RegExp(`(?<![A-Za-z0-9])${code}(?![A-Za-z0-9])`, code.length > 2 ? 'i' : '').test(text)) return true;
  if (kind === 'index') return (INDEX_WORDS[chart.s]?.test(text) ?? false) || /大盤|大盘/u.test(text) || namesStock(chart, text);
  const short = chart.n.replace(LEGAL_FORM, '').trim();
  return (SHARE_WORDS[chart.s]?.test(text) ?? false) || namesStock({ ...chart, n: '' }, text, short.length > 2 ? [short, chart.n] : [chart.n]);
}

export function quotesChange(chart: TurnStockChart, text: string): boolean {
  const shown = daysInRange(chart, stockDays(chart), 'asked');
  const size = Math.abs(stockMove(chart, shown[0], shown[shown.length - 1]).changePct);
  return size >= 0.1 && new RegExp(`(?<![\\d.])(?:${size.toFixed(2).replace('.', '\\.').replace(/0$/, '0?')}|${size.toFixed(1).replace('.', '\\.')})\\s*[%％]`).test(text);
}

const PERIOD_WORDS = /半年|走勢|走势|趨勢|趋势|均線|均线|月線|月线|季線|季线|[Kk] ?線|六個月|6 ?個月|moving average|half[- ]year|six months|6 months|trend/iu;

function askedWords(state: AgentRunState, about: (text: string) => boolean): string {
  const replies = state.turns.filter((turn) => turn.tool === AGENT_ASK_TOOL || turn.tool === AGENT_NOTE_TOOL).map((turn) => turn.observation).reverse();
  return replies.find(about) ?? state.goal;
}

const latestOf = ([first, ...others]: readonly TurnStockChart[]): TurnStockChart => others
  .filter((one) => one.f === first.f && one.q === first.q)
  .reduce((latest, one) => (lastDayOf(one) > lastDayOf(latest) ? one : latest), first);

const bySymbol = (charts: readonly TurnStockChart[]): Map<string, TurnStockChart[]> => {
  const groups = new Map<string, TurnStockChart[]>();
  for (const chart of [...charts].sort((a, b) => (a.q ?? 0) - (b.q ?? 0))) groups.set(chart.s, [...(groups.get(chart.s) ?? []), chart]);
  return groups;
};

export async function pickStockCharts(charts: readonly TurnStockChart[], text: string, askedOf?: (about: (words: string) => boolean) => string): Promise<{ picked: TurnStockChart[]; why: string }> {
  if (charts.length === 0) return { picked: [], why: '' };
  const groups = [...bySymbol(charts.filter((chart) => !chart.q || PERIOD_WORDS.test(text) || quotesChange(chart, text))).values()];
  if (groups.length === 0) return { picked: [], why: 'the half-year read unasked is not what the answer is about' };
  const official = await officialNames(groups.filter(([one]) => chartKind(one.s) === 'taiwan').map(([one]) => codeOf(one)));
  const closest = (words: string): number => Math.max(0, ...groups.filter(([one]) => chartKind(one.s) === 'currency').map(([one]) => currenciesNamed(one, words)));
  const named = ([one]: TurnStockChart[], words: string): boolean => names(one, words, official) && (chartKind(one.s) !== 'currency' || currenciesNamed(one, words) === closest(words));
  const asked = askedOf?.((words) => groups.some((group) => named(group, words))) ?? '';
  const inQuestion = groups.filter((group) => named(group, asked));
  const inText = groups.filter((group) => !inQuestion.includes(group) && named(group, text));
  let found = [...inQuestion, ...inText];
  const shares = groups.filter(([one]) => one.s !== TAIWAN_INDEX);
  const unnamed = shares.length === 1 && (chartKind(shares[0][0].s) !== 'taiwan' || !official) ? shares[0] : null;
  const marketAlone = inQuestion.length > 0 && inQuestion.every(([one]) => one.s === TAIWAN_INDEX) && !SET_AGAINST.test(asked);
  if (askedOf && unnamed && !marketAlone && (found.length === 0 || (found.every(([one]) => one.s === TAIWAN_INDEX) && chartKind(unnamed[0].s) === 'taiwan'))) found = [unnamed, ...found];
  const taiwan = (group: TurnStockChart[]): boolean => chartKind(group[0].s) === 'taiwan';
  const marketAsked = inQuestion.some((group) => group[0].s === TAIWAN_INDEX) && !inQuestion.some(taiwan) && !(unnamed && found.includes(unnamed));
  if (found.some(taiwan) && !marketAsked) found = found.filter((group) => group[0].s !== TAIWAN_INDEX);
  if (found.length === 0) return { picked: [], why: `looked up ${groups.map(([one]) => one.s).join(', ')}, named in neither the question nor the answer` };

  const overlay = MARKET_WORDS.test(asked);
  const picked = found.slice(0, STOCK_CHARTS_PER_TURN).map((group, i): TurnStockChart => {
    const quoted = group.filter((one) => quotesChange(one, text));
    const chart = latestOf(quoted.length > 0 ? quoted : group);
    const zh = askerLocale().startsWith('zh');
    const name = chart.s === TAIWAN_INDEX ? t(askerStrings(), 'stockChart.index') : (zh && official?.get(codeOf(chart))?.name) || chart.n;
    const { q: _unasked, ...kept } = chart;
    return {
      ...kept, n: name, ...(overlay && taiwan(group) ? { o: 1 as const } : {}),
      ...(i === 0 && found.length > STOCK_CHARTS_PER_TURN ? { m: found.length - STOCK_CHARTS_PER_TURN } : {}),
    };
  });
  return { picked, why: '' };
}

const foldPlace = (text: string): string => text.normalize('NFKC').toLowerCase().replaceAll('臺', '台');

function placeNamed(chart: TurnWeatherChart, words: string): number {
  const place = foldPlace(chart.n.split(/[,(（]/u)[0]).trim();
  const parts = /[a-z]/.test(place) ? [place] : place.split(/[市縣區鄉鎮\s]+/u);
  const text = foldPlace(words);
  return parts.filter((part) => part.length > 1 && text.includes(part)).length;
}

export function weatherNamed(held: readonly TurnWeatherChart[], words: string): TurnWeatherChart[] {
  const most = Math.max(0, ...held.map((chart) => placeNamed(chart, words)));
  return most === 0 ? [] : held.filter((chart) => placeNamed(chart, words) === most).slice(0, WEATHER_CHARTS_PER_TURN);
}

function pickWeatherCharts(state: AgentRunState, answer: string): TurnWeatherChart[] {
  const held = state.weatherCharts ?? [];
  const asked = weatherNamed(held, askedWords(state, (words) => weatherNamed(held, words).length > 0));
  const named = asked.length > 0 ? asked : weatherNamed(held, answer);
  return named.length > 0 ? named : held.slice(0, WEATHER_CHARTS_PER_TURN);
}

const namesStop = (place: string, nodes: readonly string[], words: string): boolean => (
  foldPlace(words).includes(foldPlace(place)) || nodes.some((node) => namesMetroStation(node, words))
);

const endsNamed = ({ n: [from, to], q }: TimetableWidget, words: string): boolean[] => [namesStop(from, q.from, words), namesStop(to, q.to, words)];

function namesDay(day: string, words: string): boolean {
  const [, month, date] = day.split('-').map(Number);
  return words.includes(day) || new RegExp(`(?<!\\d)0?${month}\\s*(?:/|月)\\s*0?${date}(?!\\d)`).test(words);
}

const namesStation = ({ n, q }: MetroWidget, words: string): boolean => n.some((name, i) => namesStop(name, [q.s[i]], words));

function ratesNamed(widget: RateWidget, words: string): RateWidget | null {
  const named = widget.w.map(({ b, q }) => pairNamed([b, q], words));
  const most = Math.max(...named);
  return most === 0 ? null : { ...widget, w: widget.w.filter((_, i) => named[i] === most).slice(0, RATES_MAX) };
}

export function widgetsNamed(held: readonly TurnWidget[], words: string): TurnWidget[] {
  return held.flatMap((widget): TurnWidget[] => {
    switch (widget.k) {
      case 'timetable': return endsNamed(widget, words).every(Boolean) ? [widget] : [];
      case 'metro': return namesStation(widget, words) ? [widget] : [];
      case 'almanac': return [widget.d, ...(widget.h?.d ?? [])].some((day) => namesDay(day, words)) ? [widget] : [];
      case 'invoice': return quotesWinningNumber(widget, words) ? [widget] : [];
      case 'rate': return [ratesNamed(widget, words)].filter((one) => one !== null);
      case 'law': return [lawCited(widget, words)].filter((one) => one !== null);
      case 'place': return foldPlace(words).includes(foldPlace(widget.name)) ? [widget] : [];
    }
  });
}

const stopsOf = ({ n, q }: TimetableWidget): string[] => [
  ...n.map(foldPlace), ...[...q.from, ...q.to].flatMap((station) => changeOptions(station as RailNode).map(({ node }) => node)),
];

function tripTimetables(held: readonly TurnWidget[], words: string): TimetableWidget[] {
  const lists = held.filter((widget) => widget.k === 'timetable');
  let kept = lists.filter((list) => endsNamed(list, words).some(Boolean));
  if (kept.length === 0) return lists;
  const stops = new Map(lists.map((list) => [list, stopsOf(list)]));
  for (let legs = 1; legs < lists.length; legs++) {
    const places = new Set(kept.flatMap((list) => stops.get(list) ?? []));
    kept = lists.filter((list) => stops.get(list)?.some((place) => places.has(place)));
  }
  return kept;
}

function dayLookedUpAfter(list: TimetableWidget, held: readonly TurnWidget[]): boolean {
  if (list.q.d !== taipeiNow(list.r).day) return false;
  const ride = ({ q }: TimetableWidget): string => JSON.stringify([q.from, q.to, q.m]);
  return held.slice(held.indexOf(list) + 1).some((one) => one.k === 'timetable' && ride(one) === ride(list) && readWidget(one) !== null);
}

function stationBoards(held: readonly TurnWidget[], words: string): MetroWidget[] {
  const boards = held.filter((widget) => widget.k === 'metro');
  const named = boards.filter((board) => namesStation(board, words));
  return named.length > 0 ? named : boards;
}

function wantsNumbers(widget: InvoiceWidget, state: AgentRunState, answer: string): boolean {
  if (state.turns.some((turn) => turn.tool === 'tw_invoice' && turn.config.numbers?.trim())) return true;
  return quotesWinningNumber(widget, answer);
}

function aboutAnswer(widget: TurnWidget, state: AgentRunState, answer: string): TurnWidget | null {
  if (widget.k === 'law') {
    const cited = lawCited(widget, answer, state.goal);
    return cited && lawThatFits(cited, WIDGET_MAX_CHARS);
  }
  if (widget.k !== 'rate') return widget;
  const only = new Set(widget.w.map(({ b, q }) => b + q)).size === 1 ? { ...widget, w: widget.w.slice(0, RATES_MAX) } : null;
  return ratesNamed(widget, askedWords(state, (words) => ratesNamed(widget, words) !== null)) ?? ratesNamed(widget, answer) ?? only;
}

function runWidgets(state: AgentRunState, answer: string): TurnWidget[] {
  const held = state.widgets ?? [];
  const trips = tripTimetables(held, `${state.goal}\n${answer}`);
  const boards = stationBoards(held, `${state.goal}\n${answer}`);
  return held.flatMap((one): TurnWidget[] => {
    const widget = aboutAnswer(one, state, answer);
    const size = JSON.stringify(widget).length;
    const why = widget === null ? 'neither the question nor the answer names any of it' : readWidget(widget) === null ? 'it does not read back whole' : size > WIDGET_MAX_CHARS ? `${size} characters`
      : widget.k === 'invoice' && !wantsNumbers(widget, state, answer) ? 'the answer gives no winning number'
        : (widget.k === 'timetable' && !trips.includes(widget)) || (widget.k === 'metro' && !boards.includes(widget)) ? 'the question and the answer are about other places'
          : widget.k === 'timetable' && dayLookedUpAfter(widget, held) ? 'the same ride was then read for another day' : '';
    sendLog(`🧩 [Agent] ${widgetKey(one)} ${why ? `not shown: ${why}` : 'shown'}`);
    return widget === null || why ? [] : [widget];
  });
}

export interface RunCharts { stockCharts: TurnStockChart[]; weatherCharts: TurnWeatherChart[]; widgets: TurnWidget[] }

export async function runCharts(state: AgentRunState, answer: string): Promise<RunCharts> {
  const { picked, why } = await pickStockCharts(state.stockCharts ?? [], answer, (about) => askedWords(state, about));
  const weatherCharts = pickWeatherCharts(state, answer);
  const shown = [...picked.map((chart) => `${chart.s} from ${chart.f}`), ...weatherCharts.map((chart) => `weather of ${chart.n}`)];
  if (shown.length > 0) sendLog(`📊 [Agent] charts: ${shown.join(', ')}`);
  if (why) sendLog(`📊 [Agent] no price chart: ${why}`);
  else if (picked.length === 0 && readPrices(state)) sendLog('📊 [Agent] no price chart: only current figures were read, or the history had nothing to draw');
  return { stockCharts: picked, weatherCharts, widgets: runWidgets(state, answer) };
}

const readPrices = (state: AgentRunState): boolean => state.turns.some((turn) => turn.tool === 'stock' || turn.tool === 'forex' || turn.tool.startsWith('mcp:tw_stock_'));
