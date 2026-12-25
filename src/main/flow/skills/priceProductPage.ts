import { findOption, money, type PageOption } from '../../../shared/pricePage';
import { fetchRawResponse } from '../../pageLoader';
import { withPublicWebOnly } from '../../net/publicWebScope';
import { isSameProduct, ProductPageError, readProductPage, type OpenPage, type ProductPage } from '../../priceSearch/productPage';
import { taipeiStamp } from '../../priceSearch/shown';
import { productLabels } from '../../products/productCard';
import { userAgentForUrl } from '../../userAgent';
import type { CheckpointStore } from '../checkpoint';
import { FlowUserError } from '../userError';
import { envelope } from './dataSources';
import { loadNewsMemory, saveNewsMemory } from './newsMemory';
import { NAVIGATION_HEADERS } from './siteFetch';

export const UNTRACKED = {
  previousLowest: '', change: '', dropped: '0', isFirstRun: '0', recordLow: '', recordLowAt: '', isRecordLow: '0', news: '', stockNews: '',
};

interface PageRecord {
  link: string;
  wanted: string;
  id: string;
  address: string;
  variant: string;
  soldOut: boolean;
  price: number | null;
  recordLow: number | null;
  recordAt: string;
}

const NAMES_LISTED = 20;
const TEXT_LINES = 10;

export interface PageStepDeps {
  openPage: OpenPage;
  now: () => Date;
  log: (line: string) => void;
  signal?: AbortSignal;
  store: CheckpointStore<unknown>;
}

export const openProductPage: OpenPage = (url, signal) => withPublicWebOnly(
  () => fetchRawResponse(url, { headers: { 'User-Agent': userAgentForUrl(url), ...NAVIGATION_HEADERS }, signal, cache: 'no-store' }),
);

function readRecord(raw: unknown, link: string, wanted: string): PageRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Partial<PageRecord>;
  const isAmount = (value: unknown): boolean => value === null || typeof value === 'number';
  const isWhole = typeof record.id === 'string' && typeof record.address === 'string' && typeof record.variant === 'string'
    && typeof record.recordAt === 'string' && typeof record.soldOut === 'boolean' && isAmount(record.price) && isAmount(record.recordLow);
  return isWhole && record.link === link && record.wanted === wanted ? record as PageRecord : null;
}

export function productPageError(err: ProductPageError, isKnown: boolean): FlowUserError {
  const english = `price_search: ${err.store}: ${err.message}`;
  const vars = { store: err.store };
  if (err.kind === 'unreadable') return new FlowUserError('flow.error.pricePageUnreadable', vars, english);
  if (err.kind === 'missing' || (err.kind === 'no-product' && isKnown)) return new FlowUserError('flow.error.pricePageGone', vars, english);
  return new FlowUserError('flow.error.pricePageNoPrice', vars, english);
}

function namesOf(options: readonly PageOption[]): string {
  const names = options.map((option) => option.label).filter(Boolean);
  return `${names.slice(0, NAMES_LISTED).join('、')}${names.length > NAMES_LISTED ? '…' : ''}`;
}

function chosenOption(page: ProductPage, wanted: string, followed: string | undefined, isTracking: boolean): PageOption | null {
  const { options } = page;
  const name = wanted || followed;
  const found = name === undefined ? undefined : findOption(options, name);
  if (found) return found;
  if (!name && options.length === 1) return options[0];
  if (name === undefined && !isTracking) return null;
  const names = namesOf(options);
  if (!name) throw new FlowUserError('flow.error.pricePageChooseOption', { options: names }, `price_search: the page has several options, set "variant" to one of: ${names}`);
  if (!names) throw new FlowUserError('flow.error.pricePageNoOptions', { option: name }, `price_search: the page has one price and names no options, so "${name}" cannot be told apart`);
  throw new FlowUserError('flow.error.pricePageOptionGone', { option: name, options: names }, `price_search: no option "${name}" on the page now; it has: ${names}`);
}

function figure(value: number | null): string {
  return value === null ? '' : String(value);
}

async function tracked(page: ProductPage, option: PageOption, record: PageRecord | null, target: Pick<PageRecord, 'link' | 'wanted'>, at: string, save: (next: PageRecord, news: string) => Promise<void>): Promise<typeof UNTRACKED> {
  const isSoldOut = option.stock === 'out';
  const price = isSoldOut ? null : option.price;
  const last = record?.price ?? null;
  const low = record?.recordLow ?? null;
  const isDrop = price !== null && last !== null && price < last;
  const isRecordLow = price !== null && low !== null && price < low;
  const wasSoldOut = record?.soldOut === true;
  const next: PageRecord = {
    ...target,
    id: page.id || record?.id || '',
    address: page.address,
    variant: option.label,
    soldOut: isSoldOut || (wasSoldOut && !option.stock && !page.stock),
    price: price ?? last,
    recordLow: price !== null && (low === null || isRecordLow) ? price : low,
    recordAt: price !== null && (low === null || isRecordLow) ? at : record?.recordAt ?? '',
  };
  const news = price === null ? '' : last === null ? 'first' : isDrop ? 'drop' : '';
  const stockNews = isSoldOut && !wasSoldOut ? 'soldout' : wasSoldOut && option.stock === 'in' ? 'restock' : '';
  await save(next, news || stockNews ? [option.label, news, stockNews, price ?? ''].join(' ') : '');
  return {
    previousLowest: figure(last),
    change: price !== null && last !== null ? String(Math.round((price - last) * 100) / 100) : '',
    dropped: isDrop ? '1' : '0',
    isFirstRun: record ? '0' : '1',
    recordLow: figure(next.recordLow),
    recordLowAt: next.recordAt,
    isRecordLow: isRecordLow ? '1' : '0',
    news,
    stockNews,
  };
}

const IN_STOCK = { in: true, out: false, '': undefined } as const;

function optionJson(option: PageOption): Record<string, unknown> {
  return { ...(option.label ? { variant: option.label } : {}), price: option.price, inStock: IN_STOCK[option.stock] };
}

function priceLine(option: PageOption, was = ''): string {
  if (option.stock === 'out') return productLabels().soldOut;
  return option.price === null ? '' : `${was ? `${money(Number(was))} → ` : ''}${money(option.price)}`;
}

function titleOf(page: ProductPage, option: PageOption | null): string {
  return [page.title, option?.label].filter(Boolean).join('｜');
}

function pageText(page: ProductPage, option: PageOption | null, was: string): string {
  if (option) return `${priceLine(option, was)}｜${page.store}｜${titleOf(page, option)}`;
  return [`${page.title}｜${page.store}`, ...page.options.slice(0, TEXT_LINES).map((one) => `${priceLine(one)}｜${one.label}`)].join('\n');
}

export async function runProductPageStep(config: Record<string, string>, link: string, stepId: string, deps: PageStepDeps): Promise<string> {
  const wanted = (config.variant ?? '').trim();
  const isTracking = config.track === 'true';
  const saved = isTracking ? await loadNewsMemory(deps.store, stepId) : null;
  const record = readRecord(saved, link, wanted);
  let page: ProductPage;
  try {
    page = await readProductPage(link, deps.openPage, deps.signal);
  } catch (err) {
    if (err instanceof ProductPageError) throw productPageError(err, record !== null);
    throw err;
  }
  if (record && !isSameProduct(record, page)) {
    throw new FlowUserError('flow.error.pricePageOtherProduct', { title: page.title }, `price_search: the link now opens another product, "${page.title}" (${page.id || page.address}), not ${record.id || record.address}`);
  }
  const option = chosenOption(page, wanted, record?.variant, isTracking);
  if (option && option.price === null && option.stock !== 'out') {
    throw productPageError(new ProductPageError('no-price', page.store, `no single TWD price for "${option.label}"`), false);
  }
  const at = taipeiStamp(deps.now());
  const tracking = isTracking && option
    ? await tracked(page, option, record, { link, wanted }, at, (next, news) => saveNewsMemory(deps.store, stepId, saved, next, { news })) : null;
  const price = option && option.stock !== 'out' ? figure(option.price) : '';
  deps.log(`🛒 [Price] ${page.store} "${page.title}"${option?.label ? ` (${option.label})` : ''}: ${option ? price || 'sold out' : `${page.options.length} options`}`);
  const document = {
    title: page.title,
    store: page.store,
    url: link,
    checkedAt: at,
    currency: 'TWD',
    ...(option ? optionJson(option) : { options: page.options.map(optionJson) }),
    ...(option && !option.stock ? { notes: ['The shop does not say whether this can be bought now.'] } : {}),
  };
  return envelope(JSON.stringify(document), {
    text: pageText(page, option, tracking?.dropped === '1' ? tracking.previousLowest : ''),
    typed: '',
    query: page.title,
    count: String(option ? 1 : page.options.length),
    lowest: price,
    highest: price,
    average: price,
    median: price,
    lowestStore: page.store,
    lowestTitle: titleOf(page, option),
    lowestUrl: link,
    unit: '',
    unitLowest: '',
    unitAverage: '',
    checkedAt: at,
    failedStores: '',
    variant: option?.label ?? '',
    inStock: option?.stock === 'in' ? '1' : option?.stock === 'out' ? '0' : '',
    ...(tracking ?? {}),
  });
}
