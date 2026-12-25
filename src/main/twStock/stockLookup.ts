import { failUnread, readAll, type DatasetStore, type UnreadSource } from '../twData/datasetStore';
import { STOCK_DATASETS } from './stockDatasets';
import type { CompanyRow, Market, QuoteRow } from './stockTypes';

export interface Security { market: Market; code: string; name: string; fullName?: string; englishName?: string; taxId?: string }

export interface Lookup {
  found: Security[];
  unresolved: { query: string; candidates: { code: string; name: string; market: Market }[] }[];
  unread: UnreadSource[];
}

const MAX_CANDIDATES = 8;

export function foldName(name: string): string {
  return name.normalize('NFKC').toLowerCase().replaceAll('臺', '台').replace(/[\s*.,，]+/gu, '').replace(/-ky$/u, '')
    .replace(/股份有限公司|有限公司/gu, '');
}

const namesOf = (security: Security): string[] => [security.name, security.fullName ?? '', security.englishName ?? ''].map(foldName).filter(Boolean);

const CODE_IN_TEXT = /(?<![\dA-Z])(\d{4,6}[A-Z]?)(?:\.TWO?)?(?![\dA-Z])/u;

function byName(text: string, securities: readonly Security[]): Security[] {
  const wanted = foldName(text);
  if (!wanted) return [];
  const exact = securities.filter((security) => namesOf(security).includes(wanted));
  if (exact.length > 0) return exact;
  const starts = securities.filter((security) => namesOf(security).some((name) => name.startsWith(wanted)));
  return starts.length > 0 ? starts : securities.filter((security) => namesOf(security).some((name) => name.includes(wanted)));
}

function match(query: string, securities: readonly Security[]): { hits: Security[]; sure: boolean } {
  const text = query.normalize('NFKC').trim().toUpperCase();
  const code = CODE_IN_TEXT.exec(text);
  if (!code) return { hits: byName(text, securities), sure: true };
  const rest = text.replace(code[0], '').replace(/[()]/gu, '');
  const wanted = foldName(rest);
  const coded = securities.filter((security) => security.code === code[1]);
  if (coded.length > 0 && (!wanted || coded.some((security) => namesOf(security).some((name) => name.includes(wanted) || wanted.includes(name))))) {
    return { hits: coded, sure: true };
  }
  const whole = coded.length > 0 ? [] : byName(text, securities);
  return whole.length > 0 ? { hits: whole, sure: true } : { hits: [...coded, ...byName(rest, securities)], sure: false };
}

function byCloseness(query: string, hits: readonly Security[]): Security[] {
  const wanted = foldName(query);
  const rank = (security: Security): number => (foldName(security.name).startsWith(wanted) ? 0 : 2) + (security.fullName ? 0 : 1);
  return [...hits].sort((a, b) => rank(a) - rank(b) || a.code.localeCompare(b.code));
}

async function allSecurities(store: DatasetStore): Promise<{ list: Security[]; unread: UnreadSource[] }> {
  const files = (['twse', 'tpex'] as const).flatMap((market) => [STOCK_DATASETS.companies[market], STOCK_DATASETS.quotes[market]]);
  const { readings, unread } = await readAll(store, files);
  if (readings.size === 0) failUnread(unread);
  const list = new Map<string, Security>();
  for (const market of ['twse', 'tpex'] as const) {
    const companies = readings.get(`${market}-companies`)?.value as { rows: CompanyRow[] } | undefined;
    const quotes = readings.get(`${market}-quotes`)?.value as { rows: QuoteRow[] } | undefined;
    for (const row of companies?.rows ?? []) list.set(row.code, row);
    for (const row of quotes?.rows ?? []) if (!list.has(row.code)) list.set(row.code, { market, code: row.code, name: row.name });
  }
  return { list: [...list.values()], unread };
}

export async function findSecurities(store: DatasetStore, queries: readonly string[]): Promise<Lookup> {
  const { list, unread } = await allSecurities(store);
  const found = new Map<string, Security>();
  const unresolved: Lookup['unresolved'] = [];
  for (const query of queries) {
    const { hits, sure } = match(query, list);
    if (sure && hits.length === 1) found.set(hits[0].code, hits[0]);
    else unresolved.push({ query, candidates: byCloseness(query, hits).slice(0, MAX_CANDIDATES).map(({ code, name, market }) => ({ code, name, market })) });
  }
  return { found: [...found.values()], unresolved, unread };
}
