import { DatabaseSync } from 'node:sqlite';
import { bigramText, foldLetterForms, ftsMatch, searchTerms } from '../../shared/kbTokens';
import type { KbChunk } from './kbChunk';
import { KB_IMAGE_EXTENSIONS } from './kbOcr';
import type { KbOcrRead } from './kbOcr';
import { readKnowledgeCut } from '../../shared/knowledgeStatus';
import type { KnowledgeCut } from '../../shared/knowledgeStatus';

export const KB_INDEX_SCHEMA_VERSION = '1';

export interface KbFileVersion {
  mtime: number;
  size?: number;
}

export interface KbContent {
  hash: string;
  mtime: number;
  size: number;
}

export interface KbFileRow {
  id: number;
  path: string;
  mtime: number;
  size: number;
  chars: number;
  chunks: number;
  error: string;
  ocr: KbOcrRead;
  aiChars: number;
  aiModel: string;
  aiAt: number;
  aiMtime: number;
  aiSize: number;
  hash: string;
  cut?: KnowledgeCut;
  aiCut?: KnowledgeCut;
}

export const KB_AI_ORD_BASE = 1_000_000;

export interface KbCarriedSummary {
  path: string;
  text: string;
  model: string;
  at: number;
  source: KbFileVersion;
  content?: KbContent;
  cut?: KnowledgeCut;
}

export interface KbChunkRow {
  id: number;
  file: number;
  path: string;
  ord: number;
  head: string;
  body: string;
}

export interface KbHit extends KbChunkRow {
  score: number;
}

const LIVE = `(chunk.ord < ${KB_AI_ORD_BASE} OR (file.ai_mtime = file.mtime AND file.ai_size = file.size))`;

function onlySql(param: number): string {
  return `(?${param} IS NULL OR file.path IN (SELECT value FROM json_each(?${param})))`;
}

function onlyParam(only: readonly string[] | undefined): string | null {
  return only ? JSON.stringify(only) : null;
}

const FOLDED_ALL = 'all';
const FOLD_CHUNKS = 50;
const FTS_AUTOMERGE = 4;

const PER_QUERY = 60;
const RRF_K = 60;

type Row = Record<string, unknown>;

function fileRow(row: Row): KbFileRow {
  return {
    id: Number(row.id),
    path: String(row.path),
    mtime: Number(row.mtime),
    size: Number(row.size),
    chars: Number(row.chars),
    chunks: Number(row.chunks),
    error: String(row.error ?? ''),
    ocr: OCR_READ[Number(row.ocr ?? 0)] ?? 'none',
    aiChars: Number(row.ai_chars ?? 0),
    aiModel: String(row.ai_model ?? ''),
    aiAt: Number(row.ai_at ?? 0),
    aiMtime: Number(row.ai_mtime ?? 0),
    aiSize: Number(row.ai_size ?? 0),
    hash: String(row.hash ?? ''),
    ...cutField('cut', row.cut),
    ...cutField('aiCut', row.ai_cut),
  };
}

const OCR_READ: readonly KbOcrRead[] = ['none', 'full', 'partial'];

function cutField<K extends 'cut' | 'aiCut'>(key: K, raw: unknown): Partial<Record<K, KnowledgeCut>> {
  if (typeof raw !== 'string' || !raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  const cut = readKnowledgeCut(parsed);
  return cut ? { [key]: cut } as Partial<Record<K, KnowledgeCut>> : {};
}

function cutText(cut: KnowledgeCut | undefined): string | null {
  return cut ? JSON.stringify(cut) : null;
}

const FILE_COLUMNS = 'id, path, mtime, size, chars, chunks, error, ocr, LENGTH(COALESCE(ai, \'\')) AS ai_chars, ai_model, ai_at, ai_mtime, ai_size, cut, ai_cut, hash';
const ADDED_FILE_COLUMNS = [['ocr', 'INTEGER DEFAULT 0'], ['ai', 'TEXT'], ['ai_model', 'TEXT'], ['ai_at', 'INTEGER DEFAULT 0'], ['ai_mtime', 'INTEGER DEFAULT 0'], ['ai_size', 'INTEGER DEFAULT 0'], ['cut', 'TEXT'], ['ai_cut', 'TEXT'], ['hash', 'TEXT']] as const;

function carriedRow(row: Row): KbCarriedSummary {
  return {
    path: String(row.path),
    text: String(row.ai),
    model: String(row.model ?? ''),
    at: Number(row.at ?? 0),
    source: { mtime: Number(row.mtime ?? 0), ...(row.size == null ? {} : { size: Number(row.size) }) },
    ...(row.hash ? { content: { hash: String(row.hash), mtime: Number(row.file_mtime), size: Number(row.file_size) } } : {}),
    ...cutField('cut', row.cut),
  };
}

const CARRIED_COLUMNS = 'path, ai, model, at, mtime, size, cut, hash, file_mtime, file_size';
const ADDED_CARRIED_COLUMNS = [['size', 'INTEGER'], ['hash', 'TEXT'], ['file_mtime', 'INTEGER'], ['file_size', 'INTEGER']] as const;

function chunkRow(row: Row): KbChunkRow {
  return {
    id: Number(row.id),
    file: Number(row.file),
    path: String(row.path),
    ord: Number(row.ord),
    head: String(row.head),
    body: String(row.body),
  };
}

export class KbIndex {
  private readonly db: DatabaseSync;

  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE IF NOT EXISTS file(id INTEGER PRIMARY KEY, path TEXT UNIQUE NOT NULL, mtime INTEGER, size INTEGER,
        chars INTEGER, chunks INTEGER, error TEXT);
      CREATE TABLE IF NOT EXISTS chunk(id INTEGER PRIMARY KEY, file INTEGER NOT NULL, ord INTEGER NOT NULL, head TEXT, body TEXT);
      CREATE INDEX IF NOT EXISTS chunk_file ON chunk(file, ord);
      CREATE TABLE IF NOT EXISTS carried_ai(path TEXT PRIMARY KEY, ai TEXT NOT NULL, model TEXT, at INTEGER, mtime INTEGER, cut TEXT);
      CREATE VIRTUAL TABLE IF NOT EXISTS fts USING fts5(head, body, content='', contentless_delete=1,
        tokenize='unicode61 remove_diacritics 2', detail=full);
    `);
    const columns = (table: string): Set<string> => new Set((this.db.prepare(`PRAGMA table_info(${table})`).all() as Row[]).map((row) => String(row.name)));
    const have = columns('file');
    for (const [name, type] of ADDED_FILE_COLUMNS) {
      if (!have.has(name)) this.db.exec(`ALTER TABLE file ADD COLUMN ${name} ${type}`);
    }
    if (!have.has('ai_size')) this.db.exec('UPDATE file SET ai_size = size');
    const carried = columns('carried_ai');
    for (const [name, type] of ADDED_CARRIED_COLUMNS) {
      if (!carried.has(name)) this.db.exec(`ALTER TABLE carried_ai ADD COLUMN ${name} ${type}`);
    }
    if (!this.db.prepare("SELECT 1 FROM meta WHERE key = 'ocrKnown'").get()) {
      const exts = ['.pdf', ...KB_IMAGE_EXTENSIONS].map((ext) => `lower(path) LIKE '%${ext}'`).join(' OR ');
      this.db.exec(`UPDATE file SET mtime = 0 WHERE ${exts}`);
      this.db.prepare("INSERT OR REPLACE INTO meta VALUES ('ocrKnown', '1')").run();
    }
    if (!this.db.prepare("SELECT 1 FROM meta WHERE key = 'ocrPagesKnown'").get()) {
      this.db.exec("UPDATE file SET mtime = 0 WHERE lower(path) LIKE '%.pdf' AND ocr = 0 AND error = ''");
      this.db.prepare("INSERT OR REPLACE INTO meta VALUES ('ocrPagesKnown', '1')").run();
    }
    const schema = this.db.prepare("SELECT value FROM meta WHERE key = 'schema'").get() as Row | undefined;
    if (!schema) {
      this.db.prepare("INSERT INTO meta VALUES ('schema', ?)").run(KB_INDEX_SCHEMA_VERSION);
      this.setMeta('folded', FOLDED_ALL);
    }
  }

  foldOlderChunks(limit = FOLD_CHUNKS): boolean {
    const folded = this.meta('folded');
    if (folded === FOLDED_ALL) return false;
    const rows = this.db.prepare('SELECT id, head, body FROM chunk WHERE id > ? ORDER BY id LIMIT ?').all(Number(folded), limit) as Row[];
    const last = rows.at(-1);
    const more = rows.length === limit && last !== undefined;
    this.transaction(() => {
      const del = this.db.prepare('DELETE FROM fts WHERE rowid = ?');
      const ins = this.db.prepare('INSERT INTO fts(rowid, head, body) VALUES (?,?,?)');
      for (const row of rows) {
        const [head, body] = [String(row.head), String(row.body)];
        if (foldLetterForms(head) === head && foldLetterForms(body) === body) continue;
        del.run(Number(row.id));
        ins.run(Number(row.id), bigramText(head), bigramText(body));
      }
      this.db.exec(`INSERT INTO fts(fts, rank) VALUES ('automerge', ${more ? 0 : FTS_AUTOMERGE})`);
      this.setMeta('folded', more ? String(last.id) : FOLDED_ALL);
    });
    return more;
  }

  meta(key: string): string {
    const row = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as Row | undefined;
    return String(row?.value ?? '');
  }

  setMeta(key: string, value: string): void {
    this.db.prepare('INSERT INTO meta VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
  }

  close(): void {
    this.db.close();
  }

  files(): KbFileRow[] {
    return (this.db.prepare(`SELECT ${FILE_COLUMNS} FROM file ORDER BY path`).all() as Row[]).map(fileRow);
  }

  private dropChunks(fileId: number, part: 'all' | 'own' | 'ai' = 'all'): void {
    const where = part === 'all' ? '' : part === 'own' ? ` AND ord < ${KB_AI_ORD_BASE}` : ` AND ord >= ${KB_AI_ORD_BASE}`;
    const ids = (this.db.prepare(`SELECT id FROM chunk WHERE file = ?${where}`).all(fileId) as Row[]).map((row) => Number(row.id));
    const del = this.db.prepare('DELETE FROM fts WHERE rowid = ?');
    for (const id of ids) del.run(id);
    this.db.prepare(`DELETE FROM chunk WHERE file = ?${where}`).run(fileId);
  }

  private insertChunks(fileId: number, chunks: readonly KbChunk[], ordBase = 0): void {
    const insChunk = this.db.prepare('INSERT INTO chunk(file, ord, head, body) VALUES (?,?,?,?)');
    const insFts = this.db.prepare('INSERT INTO fts(rowid, head, body) VALUES (?,?,?)');
    for (const chunk of chunks) {
      const id = Number(insChunk.run(fileId, ordBase + chunk.ord, chunk.head, chunk.body).lastInsertRowid);
      insFts.run(id, bigramText(chunk.head), bigramText(chunk.body));
    }
  }

  private transaction(work: () => void): void {
    this.db.exec('BEGIN');
    try {
      work();
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  putFile(path: string, mtime: number, size: number, chunks: readonly KbChunk[], error = '', ocr: KbOcrRead = 'none', cut?: KnowledgeCut): void {
    this.transaction(() => {
      const existing = this.db.prepare('SELECT id FROM file WHERE path = ?').get(path) as Row | undefined;
      let fileId: number;
      const chars = chunks.reduce((sum, chunk) => sum + chunk.body.length, 0);
      if (existing) {
        fileId = Number(existing.id);
        this.dropChunks(fileId, 'own');
        this.db.prepare('UPDATE file SET mtime = ?, size = ?, chars = ?, chunks = ?, error = ?, ocr = ?, cut = ?, hash = NULL WHERE id = ?')
          .run(mtime, size, chars, chunks.length, error, OCR_READ.indexOf(ocr), cutText(cut), fileId);
      } else {
        const result = this.db.prepare('INSERT INTO file(path, mtime, size, chars, chunks, error, ocr, cut) VALUES (?,?,?,?,?,?,?,?)')
          .run(path, mtime, size, chars, chunks.length, error, OCR_READ.indexOf(ocr), cutText(cut));
        fileId = Number(result.lastInsertRowid);
      }
      this.insertChunks(fileId, chunks);
    });
  }

  setAi(path: string, text: string, chunks: readonly KbChunk[], model: string, at: number, source?: KbFileVersion, cut?: KnowledgeCut): boolean {
    const row = this.fileByPath(path);
    if (!row) return false;
    this.transaction(() => {
      this.db.prepare('DELETE FROM carried_ai WHERE path = ? AND at = ? AND model = ?').run(path, row.aiAt, row.aiModel);
      if (!text) return this.clearAi(row.id);
      this.dropChunks(row.id, 'ai');
      this.db.prepare('UPDATE file SET ai = ?, ai_model = ?, ai_at = ?, ai_mtime = ?, ai_size = ?, ai_cut = ? WHERE id = ?')
        .run(text, model, at, source?.mtime ?? row.mtime, source?.size ?? row.size, cutText(cut), row.id);
      this.insertChunks(row.id, chunks, KB_AI_ORD_BASE);
    });
    return true;
  }

  private clearAi(fileId: number): void {
    this.dropChunks(fileId, 'ai');
    this.db.prepare('UPDATE file SET ai = NULL, ai_model = NULL, ai_at = 0, ai_mtime = 0, ai_size = 0, ai_cut = NULL, hash = NULL WHERE id = ?').run(fileId);
  }

  summariesToCarry(): KbCarriedSummary[] {
    const onFiles = this.db.prepare(`SELECT path, ai, ai_model AS model, ai_at AS at, ai_mtime AS mtime, ai_size AS size, ai_cut AS cut,
      hash, file.mtime AS file_mtime, file.size AS file_size FROM file WHERE ai IS NOT NULL AND ai <> ''`).all() as Row[];
    return [...new Map([...onFiles.map(carriedRow), ...this.carriedSummaries()].map((summary) => [summary.path, summary])).values()];
  }

  carriedSummaries(): KbCarriedSummary[] {
    return (this.db.prepare(`SELECT ${CARRIED_COLUMNS} FROM carried_ai ORDER BY path`).all() as Row[]).map(carriedRow);
  }

  carrySummaries(list: readonly KbCarriedSummary[]): void {
    if (list.length > 0) this.transaction(() => this.insertCarried(list));
  }

  private insertCarried(list: readonly KbCarriedSummary[]): void {
    const insert = this.db.prepare(`INSERT OR REPLACE INTO carried_ai(${CARRIED_COLUMNS}) VALUES (?,?,?,?,?,?,?,?,?,?)`);
    for (const { path, text, model, at, source, cut, content } of list) {
      insert.run(path, text, model, at, source.mtime, source.size ?? null, cutText(cut), content?.hash ?? null, content?.mtime ?? null, content?.size ?? null);
    }
  }

  moveSummaries(moves: readonly { from: string; waiting: boolean; to: KbCarriedSummary }[]): void {
    if (moves.length === 0) return;
    const forget = this.db.prepare('DELETE FROM carried_ai WHERE path = ?');
    this.transaction(() => {
      for (const { from, waiting, to } of moves) {
        if (waiting) forget.run(from);
        const left = from === to.path ? undefined : this.fileByPath(from);
        if (left && (!waiting || (left.aiAt === to.at && left.aiModel === to.model))) this.clearAi(left.id);
      }
      this.insertCarried(moves.map(({ to }) => to));
    });
  }

  carriedSummary(path: string): KbCarriedSummary | undefined {
    const row = this.db.prepare(`SELECT ${CARRIED_COLUMNS} FROM carried_ai WHERE path = ?`).get(path) as Row | undefined;
    return row && carriedRow(row);
  }

  forgetCarried(path: string): void {
    this.db.prepare('DELETE FROM carried_ai WHERE path = ?').run(path);
  }

  setHash(row: Pick<KbFileRow, 'path' | 'mtime' | 'size'>, hash: string): void {
    this.db.prepare('UPDATE file SET hash = ? WHERE path = ? AND mtime = ? AND size = ?').run(hash, row.path, row.mtime, row.size);
  }

  aiText(path: string): string {
    const row = this.db.prepare('SELECT ai FROM file WHERE path = ?').get(path) as Row | undefined;
    return String(row?.ai ?? '');
  }

  ownText(path: string, max: number): string {
    const row = this.fileByPath(path);
    if (!row) return '';
    const parts: string[] = [];
    let length = 0;
    for (const chunk of this.fileChunks(row.id, 0, KB_AI_ORD_BASE - 1)) {
      if (length >= max) break;
      parts.push(chunk.body);
      length += chunk.body.length + 2;
    }
    return parts.join('\n\n').slice(0, max);
  }

  removeFile(path: string): void {
    const existing = this.db.prepare('SELECT id FROM file WHERE path = ?').get(path) as Row | undefined;
    if (!existing) return;
    this.transaction(() => {
      this.dropChunks(Number(existing.id));
      this.db.prepare('DELETE FROM file WHERE id = ?').run(Number(existing.id));
    });
  }

  search(queries: readonly string[], limit: number, only?: readonly string[]): KbHit[] {
    const scores = new Map<number, number>();
    const rank = this.db.prepare(`SELECT fts.rowid AS id FROM fts JOIN chunk ON chunk.id = fts.rowid JOIN file ON file.id = chunk.file
      WHERE fts MATCH ?1 AND ${LIVE} AND ${onlySql(2)} ORDER BY bm25(fts, 2.0, 1.0) LIMIT ?3`);
    for (const terms of searchTerms(queries)) {
      const match = ftsMatch(terms);
      if (!match) continue;
      const rows = rank.all(match, onlyParam(only), PER_QUERY) as Row[];
      rows.forEach((row, index) => {
        const id = Number(row.id);
        scores.set(id, (scores.get(id) ?? 0) + 1 / (RRF_K + index + 1));
      });
    }
    const top = [...scores.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);
    const byId = new Map(this.chunks(top.map(([id]) => id)).map((row) => [row.id, row]));
    return top.flatMap(([id, score]) => {
      const row = byId.get(id);
      return row ? [{ ...row, score }] : [];
    });
  }

  chunks(ids: readonly number[]): KbChunkRow[] {
    if (ids.length === 0) return [];
    const marks = ids.map(() => '?').join(',');
    return (this.db.prepare(`SELECT chunk.*, file.path AS path FROM chunk JOIN file ON file.id = chunk.file WHERE chunk.id IN (${marks})`)
      .all(...ids) as Row[]).map(chunkRow);
  }

  fileChunks(fileId: number, fromOrd = 0, toOrd = Number.MAX_SAFE_INTEGER): KbChunkRow[] {
    return (this.db.prepare('SELECT chunk.*, file.path AS path FROM chunk JOIN file ON file.id = chunk.file WHERE chunk.file = ? AND ord BETWEEN ? AND ? ORDER BY ord')
      .all(fileId, fromOrd, toOrd) as Row[]).map(chunkRow);
  }

  liveChunks(fileId: number): KbChunkRow[] {
    return (this.db.prepare(`SELECT chunk.*, file.path AS path FROM chunk JOIN file ON file.id = chunk.file WHERE chunk.file = ? AND ${LIVE} ORDER BY ord`)
      .all(fileId) as Row[]).map(chunkRow);
  }

  liveSize(only?: readonly string[]): { chunks: number; chars: number } {
    const row = this.db.prepare(`SELECT COUNT(*) AS chunks, COALESCE(SUM(LENGTH(chunk.head) + LENGTH(chunk.body)), 0) AS chars
      FROM chunk JOIN file ON file.id = chunk.file WHERE ${LIVE} AND ${onlySql(1)}`).get(onlyParam(only)) as Row;
    return { chunks: Number(row.chunks), chars: Number(row.chars) };
  }

  fileByPath(path: string): KbFileRow | undefined {
    const row = this.db.prepare(`SELECT ${FILE_COLUMNS} FROM file WHERE path = ?`).get(path) as Row | undefined;
    return row ? fileRow(row) : undefined;
  }

  totals(): { files: number; chunks: number; chars: number } {
    const row = this.db.prepare('SELECT COUNT(*) AS files, COALESCE(SUM(chunks), 0) AS chunks, COALESCE(SUM(chars), 0) AS chars FROM file').get() as Row;
    return { files: Number(row.files), chunks: Number(row.chunks), chars: Number(row.chars) };
  }
}
