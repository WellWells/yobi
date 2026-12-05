import { DatabaseSync } from 'node:sqlite';
import { bigramText, ftsMatch, queryTerms } from '../../shared/kbTokens';
import type { KbChunk } from './kbChunk';
import { KB_IMAGE_EXTENSIONS } from './kbOcr';
import type { KbOcrRead } from './kbOcr';
import { readKnowledgeCut } from '../../shared/knowledgeStatus';
import type { KnowledgeCut } from '../../shared/knowledgeStatus';

export const KB_INDEX_SCHEMA_VERSION = '1';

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
  cut?: KnowledgeCut;
  aiCut?: KnowledgeCut;
}

export const KB_AI_ORD_BASE = 1_000_000;

export interface KbCarriedSummary {
  path: string;
  text: string;
  model: string;
  at: number;
  sourceMtime: number;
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

const LIVE = `(chunk.ord < ${KB_AI_ORD_BASE} OR file.ai_mtime = file.mtime)`;

function onlySql(param: number): string {
  return `(?${param} IS NULL OR file.path IN (SELECT value FROM json_each(?${param})))`;
}

function onlyParam(only: readonly string[] | undefined): string | null {
  return only ? JSON.stringify(only) : null;
}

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

const FILE_COLUMNS = 'id, path, mtime, size, chars, chunks, error, ocr, LENGTH(COALESCE(ai, \'\')) AS ai_chars, ai_model, ai_at, ai_mtime, cut, ai_cut';
const ADDED_FILE_COLUMNS = [['ocr', 'INTEGER DEFAULT 0'], ['ai', 'TEXT'], ['ai_model', 'TEXT'], ['ai_at', 'INTEGER DEFAULT 0'], ['ai_mtime', 'INTEGER DEFAULT 0'], ['cut', 'TEXT'], ['ai_cut', 'TEXT']] as const;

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
    const have = new Set((this.db.prepare('PRAGMA table_info(file)').all() as Row[]).map((row) => String(row.name)));
    for (const [name, type] of ADDED_FILE_COLUMNS) {
      if (!have.has(name)) this.db.exec(`ALTER TABLE file ADD COLUMN ${name} ${type}`);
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
    if (!schema) this.db.prepare("INSERT INTO meta VALUES ('schema', ?)").run(KB_INDEX_SCHEMA_VERSION);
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
        this.db.prepare('UPDATE file SET mtime = ?, size = ?, chars = ?, chunks = ?, error = ?, ocr = ?, cut = ? WHERE id = ?')
          .run(mtime, size, chars, chunks.length, error, OCR_READ.indexOf(ocr), cutText(cut), fileId);
      } else {
        const result = this.db.prepare('INSERT INTO file(path, mtime, size, chars, chunks, error, ocr, cut) VALUES (?,?,?,?,?,?,?,?)')
          .run(path, mtime, size, chars, chunks.length, error, OCR_READ.indexOf(ocr), cutText(cut));
        fileId = Number(result.lastInsertRowid);
      }
      this.insertChunks(fileId, chunks);
    });
  }

  setAi(path: string, text: string, chunks: readonly KbChunk[], model: string, at: number, sourceMtime?: number, cut?: KnowledgeCut): boolean {
    const row = this.fileByPath(path);
    if (!row) return false;
    this.transaction(() => {
      this.dropChunks(row.id, 'ai');
      this.db.prepare('UPDATE file SET ai = ?, ai_model = ?, ai_at = ?, ai_mtime = ?, ai_cut = ? WHERE id = ?')
        .run(text || null, text ? model : null, text ? at : 0, text ? sourceMtime ?? row.mtime : 0, text ? cutText(cut) : null, row.id);
      if (text) this.insertChunks(row.id, chunks, KB_AI_ORD_BASE);
    });
    return true;
  }

  summariesToCarry(): KbCarriedSummary[] {
    const rows = this.db.prepare(`SELECT path, ai, ai_model AS model, ai_at AS at, ai_mtime AS mtime, ai_cut AS cut FROM file WHERE ai IS NOT NULL AND ai <> ''
      UNION ALL SELECT path, ai, model, at, mtime, cut FROM carried_ai`).all() as Row[];
    const byPath = new Map<string, KbCarriedSummary>();
    for (const row of rows) {
      const path = String(row.path);
      if (byPath.has(path)) continue;
      byPath.set(path, { path, text: String(row.ai), model: String(row.model ?? ''), at: Number(row.at ?? 0), sourceMtime: Number(row.mtime ?? 0), ...cutField('cut', row.cut) });
    }
    return [...byPath.values()];
  }

  carrySummaries(list: readonly KbCarriedSummary[]): void {
    if (list.length === 0) return;
    const insert = this.db.prepare('INSERT OR REPLACE INTO carried_ai(path, ai, model, at, mtime, cut) VALUES (?,?,?,?,?,?)');
    this.transaction(() => {
      for (const item of list) insert.run(item.path, item.text, item.model, item.at, item.sourceMtime, cutText(item.cut));
    });
  }

  takeCarriedSummary(path: string): KbCarriedSummary | undefined {
    const row = this.db.prepare('SELECT path, ai, model, at, mtime, cut FROM carried_ai WHERE path = ?').get(path) as Row | undefined;
    if (!row) return undefined;
    this.db.prepare('DELETE FROM carried_ai WHERE path = ?').run(path);
    return { path, text: String(row.ai), model: String(row.model ?? ''), at: Number(row.at ?? 0), sourceMtime: Number(row.mtime ?? 0), ...cutField('cut', row.cut) };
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
    for (const query of queries) {
      const match = ftsMatch(queryTerms(query));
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
