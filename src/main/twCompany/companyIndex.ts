import { DatabaseSync } from 'node:sqlite';
import { errorText } from '../../shared/errorText';
import type { Notes } from './companyApi';
import { byId, byName, present, type Hits } from './companyLookup';
import { companyKey, FILES, TAX_PAGE, validBusinessId, type Source } from './companySources';
import type { CompanyStore, IndexRead } from './companyStore';

interface Item extends Notes {
  key: string;
  hits: Hits;
  missing: string[];
  invalid: boolean;
  preparing?: Source;
  fallback?: boolean;
  nameMatch?: 'exact' | 'substring';
  error?: string;
}

function itemFor(key: string): Item {
  return {
    key, invalid: /^\d+$/u.test(key) && !validBusinessId(key),
    sources: [], unread: [], missing: [], hits: { total: 0, matches: [] },
  };
}

function record(item: Item, source: Source, read: IndexRead) {
  if (read.note) item.sources.push(read.note);
  if (read.unread) item.unread.push(read.unread);
  if (!read.file) item.missing.push(source);
  if (read.preparing) item.preparing ??= source;
}

type Load = (source: Source, localOnly?: boolean) => Promise<IndexRead>;

async function names(items: Item[], load: Load, limit: number, signal: AbortSignal) {
  let pending = items.filter((item) => !/^\d+$/u.test(item.key));
  for (const source of ['active', 'suspended', 'inactive'] as const) {
    if (!pending.length) return;
    try {
      const read = await load(source);
      for (const item of pending) record(item, source, read);
      if (!read.file) return;
      const hits = await byName(read.file, source, pending.map((item) => item.key), limit, signal);
      pending.forEach((item, i) => {
        item.hits = hits[i];
        const first = item.hits.matches[0];
        if (first) item.nameMatch = first.key === item.key ? 'exact' : 'substring';
      });
      pending = pending.filter((item) => !item.hits.total);
    } catch (error) {
      for (const item of pending) item.error = errorText(error);
      return;
    }
  }
}

const API_ID = /\/api\/\w+\/\d{8}$/u;

async function identify(item: Item, store: CompanyStore, load: Load, signal: AbortSignal) {
  const named = item.hits.matches[0];
  if (item.hits.total > 1) return;
  const id = named?.id ?? item.key;
  try {
    const api = await store.api.lookup(id, item, signal);
    if (item.unread.length) item.missing.push('api');
    if (api === 'invalid_id') {
      item.invalid = true;
      return;
    }
    if (api && api !== 'unread') {
      item.hits = { total: 1, matches: [api] };
      return;
    }
    const fallback = api === 'unread';
    const activeUnknown = fallback && item.unread.some((r) => r.url.includes('/businessRegistration/'));
    item.fallback = fallback;
    if (named && (activeUnknown || named.source !== 'active')) return;
    item.hits = { total: 0, matches: [] };
    for (const source of ['active', 'suspended', 'inactive'] as const) {
      if (source === 'active' && !activeUnknown) continue;
      const read = await load(source, fallback);
      if (!read.file && !read.note && !read.unread) continue;
      record(item, source, read);
      if (!read.file) {
        if (read.preparing) return;
        continue;
      }
      item.hits = byId(read.file, source, id);
      if (item.hits.total) return;
    }
    if (named) item.missing.push('current_registration');
  } catch (error) {
    item.error = errorText(error);
  }
}

export async function checkCompanies(store: CompanyStore, queries: string[]) {
  const signal = store.deadline();
  const keys = queries.map(companyKey);
  const items = new Map(keys.map((key) => [key, itemFor(key)]));
  const unique = [...items.values()];
  const valid = unique.filter((item) => !item.invalid);
  const limit = Math.min(10, Math.ceil(100 / queries.length));
  const reads = new Map<string, Promise<IndexRead>>();
  function load(source: Source, localOnly = false) {
    const key = `${source}-${localOnly}`;
    let read = reads.get(key);
    if (!read) {
      read = store.index(source, signal, localOnly).catch((error) => {
        const { name, url } = FILES[source];
        return { unread: { name, url, error: errorText(error) } };
      });
      reads.set(key, read);
    }
    return read;
  }

  const pcc = valid.length ? load('pcc') : undefined;
  const lookup = (item: Item) => identify(item, store, load, signal);
  const byNumber = valid.filter((item) => validBusinessId(item.key)).map(lookup);
  await names(valid, load, limit, signal);
  await Promise.all([...byNumber, ...valid.filter((item) => item.nameMatch).map(lookup)]);
  const read = await pcc;
  if (read) for (const item of valid) record(item, 'pcc', read);
  const db = read?.file ? new DatabaseSync(read.file, { readOnly: true }) : undefined;
  try {
    const results = queries.map((query, i) => {
      const item = items.get(keys[i])!;
      if (item.invalid) return { query, status: 'invalid_id', total: 0, shown: 0 };
      const { key, hits, missing, error, preparing } = item;
      return {
        query, ...present(key, hits, db, !!missing.length || !!error, limit),
        ...(item.nameMatch ? { name_match: item.nameMatch } : {}),
        ...(error ? { error } : {}),
        ...(preparing ? { index_preparing: preparing } : {}),
        ...(item.fallback && hits.total ? { fallback: 'local_index' } : {}),
        ...(missing.length ? { missing } : {}),
      };
    });
    const sources = [...new Map(unique.flatMap((item) => item.sources).map((note) => [`${note.name} ${note.data_date}`, note])).values()];
    const unread = [...new Map(unique.flatMap((item) => item.unread).map((note) => [note.url, note])).values()]
      .map((note) => ({ ...note, ...(API_ID.test(note.url) ? { business_id: note.url.slice(-8) } : {}), url: note.name === FILES.pcc.name ? FILES.pcc.page : TAX_PAGE }));
    const missing = [...new Set(unique.flatMap((item) => item.missing))];
    const complete = !missing.length && !unique.some((item) => item.error || item.invalid);
    return { sources, unread, total: results.length, shown: results.length, coverage: { complete, missing }, results };
  } finally { db?.close(); }
}
