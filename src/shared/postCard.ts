export interface PostCard {
  title: string;
  board: string;
  author: string;
  name: string;
  at: number;
  from: string;
  push: number;
  boo: number;
  arrow: number;
}

export interface TurnPostCard extends PostCard {
  h: string;
}

export function formatPostTime(ms: number): string {
  if (!ms) return '';
  return new Date(ms).toLocaleString('sv-SE', { hour12: false }).slice(0, 16);
}

const TEXT_FIELDS = ['title', 'board', 'author', 'name', 'from', 'h'] as const;
const COUNT_FIELDS = ['at', 'push', 'boo', 'arrow'] as const;

function lf(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

export function readPostCard(raw: unknown, response: string): { card: TurnPostCard; rest: string } | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  if (!TEXT_FIELDS.every((key) => typeof value[key] === 'string')) return null;
  if (!COUNT_FIELDS.every((key) => typeof value[key] === 'number' && Number.isFinite(value[key]) && (value[key] as number) >= 0)) return null;
  const card = Object.fromEntries([...TEXT_FIELDS, ...COUNT_FIELDS].map((key) => [key, value[key]])) as unknown as TurnPostCard;
  const opening = lf(card.h);
  const answer = lf(response);
  if (!opening.trim() || !answer.startsWith(opening)) return null;
  return { card, rest: answer.slice(opening.length).replace(/^\s+/, '') };
}

export function postCardForTurn(json: string | undefined, response: string): TurnPostCard | null {
  if (!json) return null;
  try {
    return readPostCard(JSON.parse(json), response)?.card ?? null;
  } catch {
    return null;
  }
}
