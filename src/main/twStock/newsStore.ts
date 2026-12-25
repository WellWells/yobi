import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { addDays } from '../rail/railTime';
import type { Market, NewsFile, NewsRow } from './stockTypes';

export const NEWS_KEEP_DAYS = 180;
const NEWS_FILE = 'stock-news.db';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS news (
    market TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, day TEXT NOT NULL, time TEXT NOT NULL, subject TEXT NOT NULL,
    subject_key TEXT NOT NULL, clause TEXT NOT NULL, event_day TEXT, body TEXT NOT NULL, revised INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (market, code, day, time, subject_key)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS news_day ON news (day);
  CREATE TABLE IF NOT EXISTS covered (market TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY (market, day)) WITHOUT ROWID;
`;

export interface NewsQuery { codes?: readonly string[]; words?: readonly string[]; from: string; to: string; limit: number }
export interface StoredNews extends NewsRow { revised: boolean }

const subjectKey = (subject: string): string => createHash('sha256').update(subject.normalize('NFKC').replace(/\s+/gu, '')).digest('hex').slice(0, 24);
const escapeLike = (word: string): string => word.replace(/[\\%_]/gu, (char) => `\\${char}`);

function openNews(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
    db.exec(SCHEMA);
    return db;
  } catch (err) {
    db.close();
    throw err;
  }
}

export class NewsStore {
  private readonly db: DatabaseSync;
  private readonly held = new WeakSet<NewsFile>();

  constructor(dir: string | null) {
    if (dir) fs.mkdirSync(dir, { recursive: true });
    const file = dir ? path.join(dir, NEWS_FILE) : ':memory:';
    try {
      this.db = openNews(file);
    } catch (err) {
      if (!dir || !/not a database|malformed/iu.test(String(err))) throw err;
      for (const suffix of ['', '-wal', '-shm']) fs.rmSync(`${file}${suffix}`, { force: true });
      this.db = openNews(file);
    }
  }

  add(market: Market, file: NewsFile): void {
    if (this.held.has(file)) return;
    const insert = this.db.prepare(`
      INSERT INTO news (market, code, name, day, time, subject, subject_key, clause, event_day, body) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT DO UPDATE SET body = excluded.body, clause = excluded.clause, event_day = excluded.event_day, revised = 1
      WHERE body <> excluded.body OR clause <> excluded.clause OR event_day IS NOT excluded.event_day`);
    const cover = this.db.prepare('INSERT OR IGNORE INTO covered (market, day) VALUES (?, ?)');
    this.db.exec('BEGIN');
    try {
      for (const row of file.rows) {
        insert.run(market, row.code, row.name, row.day, row.time, row.subject, subjectKey(row.subject), row.clause, row.eventDay, row.body);
      }
      if (file.coveredDay) {
        if (file.unreadable === 0) cover.run(market, file.coveredDay);
        const oldest = addDays(file.coveredDay, -NEWS_KEEP_DAYS);
        this.db.prepare('DELETE FROM news WHERE market = ? AND day < ?').run(market, oldest);
        this.db.prepare('DELETE FROM covered WHERE market = ? AND day < ?').run(market, oldest);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    this.held.add(file);
  }

  search(query: NewsQuery): { total: number; rows: StoredNews[] } {
    const where = ['day BETWEEN ? AND ?'];
    const values: SQLInputValue[] = [query.from, query.to];
    if (query.codes && query.codes.length > 0) {
      where.push(`code IN (${query.codes.map(() => '?').join(', ')})`);
      values.push(...query.codes);
    }
    for (const word of query.words ?? []) {
      where.push(`(subject LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\')`);
      values.push(`%${escapeLike(word)}%`, `%${escapeLike(word)}%`);
    }
    const filter = where.join(' AND ');
    const { total } = this.db.prepare(`SELECT COUNT(*) AS total FROM news WHERE ${filter}`).get(...values) as { total: number };
    const rows = this.db.prepare(`SELECT * FROM news WHERE ${filter} ORDER BY day DESC, time DESC, code LIMIT ?`).all(...values, query.limit) as Record<string, unknown>[];
    return {
      total,
      rows: rows.map((row) => ({
        market: row.market as Market, code: String(row.code), name: String(row.name), day: String(row.day), time: String(row.time),
        subject: String(row.subject), clause: String(row.clause), eventDay: row.event_day === null ? null : String(row.event_day), body: String(row.body),
        revised: row.revised === 1,
      })),
    };
  }

  days(market: Market, from: string, to: string): string[] {
    return (this.db.prepare('SELECT day FROM covered WHERE market = ? AND day BETWEEN ? AND ? ORDER BY day').all(market, from, to) as { day: string }[]).map((row) => row.day);
  }

  partialDays(market: Market, from: string, to: string): string[] {
    return (this.db.prepare('SELECT DISTINCT day FROM news WHERE market = ? AND day BETWEEN ? AND ? AND day NOT IN (SELECT day FROM covered WHERE market = ?) ORDER BY day')
      .all(market, from, to, market) as { day: string }[]).map((row) => row.day);
  }

  close(): void {
    this.db.close();
  }
}
