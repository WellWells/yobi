import { DatabaseSync } from 'node:sqlite';
import { numberOrNull, rocDay } from '../twData/twValues';
import type { Row } from './companyApi';
import { runWorker } from './companyBuild';
import { rejection, validBusinessId, type Source } from './companySources';

export interface Hits { total: number; matches: Row[] }
const LIMIT = 10;

const SEARCH = `
const { workerData: { file, source, keys, limit }, parentPort } = require('node:worker_threads');
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(file, {readOnly:true});
const results = keys.map(key => {
  for (const where of key.endsWith('公司') ? ['key = ?', 'instr(key, ?) > 0'] : ['instr(key, ?) > 0']) {
    const total = db.prepare('SELECT COUNT(*) AS n FROM firms INDEXED BY names WHERE ' + where).get(key).n;
    if (!total) continue;
    const rows = db.prepare('SELECT * FROM firms WHERE rowid IN (SELECT rowid FROM firms INDEXED BY names WHERE ' + where + ' LIMIT 50000) ORDER BY key = ? DESC, CAST(capital AS INTEGER) DESC LIMIT ?').all(key, key, limit);
    return {total, matches: rows.map(row => ({...row, source}))};
  }
  return {total:0, matches:[]};
});
db.close();
parentPort.postMessage(results);
`;

export function byName(file: string, source: Source, keys: string[], limit: number, signal: AbortSignal) {
  return runWorker<Hits[]>(SEARCH, { file, source, keys, limit }, signal);
}

export function byId(file: string, source: Source, id: string): Hits {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const rows = db.prepare('SELECT * FROM firms WHERE id = ?').all(id) as Row[];
    return { total: rows.length, matches: rows.slice(0, LIMIT).map((row) => ({ ...row, source })) };
  } finally { db.close(); }
}

function bans(db: DatabaseSync | undefined, id: string) {
  if (!db || !validBusinessId(id)) return null;
  const total = Number(db.prepare('SELECT COUNT(*) AS n FROM banned WHERE id=?').get(id)?.n);
  const rows = db.prepare('SELECT * FROM banned WHERE id=? LIMIT ?').all(id, LIMIT) as Row[];
  return { total, shown: rows.length, records: rows.map(rejection) };
}

const MEANINGS: Record<string, string> = {
  active: 'The tax register lists this business as operating.',
  suspended: 'The tax register reports a suspension of business.',
  inactive: 'The tax register lists this business as otherwise non-operating, which does not establish legal dissolution.',
  nonprofit: 'This ID belongs to a non-business organization, not an operating-status record.',
  school: 'This ID belongs to a school and does not establish business operating status.',
};

function candidate(row: Row) {
  return {
    company_id: row.id, name: row.name, address: row.address ?? null,
    status: row.source, status_meaning: MEANINGS[row.source],
  };
}

function company(row: Row, pcc?: DatabaseSync) {
  return {
    ...candidate(row), suspended_since: rocDay(row.suspended), capital_ntd: numberOrNull(row.capital),
    established: rocDay(row.founded), industries: row.industries ? row.industries.split('\n') : [],
    uses_uniform_invoice: row.invoice === 'Y' ? true : row.invoice === 'N' ? false : null,
    ...(row.city ? { city: row.city, modified: rocDay(row.modified), change_reason: row.reason } : {}),
    ...(row.type ? { business_type: row.type } : {}),
    ...(row.headquarters ? { headquarters_id: row.headquarters } : {}),
    procurement_exclusions: bans(pcc, row.id),
  };
}

export function present(key: string, hits: Hits, pcc: DatabaseSync | undefined, incomplete: boolean, limit: number) {
  const { total, matches } = hits;
  if (total === 1) return { status: 'match', total, shown: 1, company: company(matches[0], pcc) };
  if (total > 1) {
    const candidates = matches.slice(0, limit).map(candidate);
    return { status: 'candidates', total, shown: candidates.length, candidates };
  }
  return {
    status: incomplete ? 'incomplete' : 'no_match', total: 0, shown: 0,
    ...(validBusinessId(key) ? { procurement_exclusions: bans(pcc, key) } : {}),
  };
}

