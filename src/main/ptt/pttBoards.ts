import { load } from 'cheerio';

export const PTT_BOARDS_FILE = 'ptt-boards.json';

export interface PttBoardEntry {
  board: string;
  cls: string;
  title: string;
  short: string;
}

const DEFAULT_LIMIT = 10;

export function parseClassPage(html: string): { classIds: string[]; boards: PttBoardEntry[] } {
  const $ = load(html);
  const classIds: string[] = [];
  const boards: PttBoardEntry[] = [];
  for (const el of $('a.board').toArray()) {
    const row = $(el);
    const href = row.attr('href') ?? '';
    const classId = /^\/cls\/(\d+)$/.exec(href)?.[1];
    if (classId) {
      if (!classIds.includes(classId)) classIds.push(classId);
      continue;
    }
    const board = row.find('div.board-name').first().text().trim();
    if (!board || !/^\/bbs\/[^/]+\/index\.html$/.test(href)) continue;
    const title = row.find('div.board-title').first().text().replace(/^\s*◎\s*/, '').trim();
    boards.push({
      board,
      cls: row.find('div.board-class').first().text().trim(),
      title,
      short: /^\[([^\]]*)\]/.exec(title)?.[1].trim() ?? '',
    });
  }
  return { classIds, boards };
}

function rankOf(entry: PttBoardEntry, query: string): number {
  const name = entry.board.toLowerCase();
  if (name === query) return 0;
  if (entry.short !== '' && entry.short.toLowerCase() === query) return 1;
  if (name.startsWith(query)) return 2;
  const fields = [entry.short, entry.title, entry.cls, entry.board];
  return fields.some((field) => field.toLowerCase().includes(query)) ? 3 : -1;
}

export function findBoards(entries: readonly PttBoardEntry[], query: string, limit = DEFAULT_LIMIT): PttBoardEntry[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return [];
  return entries
    .map((entry, index) => ({ entry, index, rank: rankOf(entry, needle) }))
    .filter((hit) => hit.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .slice(0, Math.max(0, limit))
    .map((hit) => hit.entry);
}
