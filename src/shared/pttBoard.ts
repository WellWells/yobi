export const PTT_MAX_SCORE = 100;

export const PTT_SCORE_MODES = ['none', 'push', 'boo'] as const;

export type PttScoreMode = (typeof PTT_SCORE_MODES)[number];

const OPERATOR_KEYS = new Set(['recommend', 'author', 'thread']);

export function pttKeywordHasOperator(keyword: string): boolean {
  return keyword.split(/\s+/).some((token) => {
    const colon = token.indexOf(':');
    return colon > 0 && colon < token.length - 1 && OPERATOR_KEYS.has(token.slice(0, colon).toLowerCase());
  });
}

export function parsePttScoreMode(raw: string | undefined): PttScoreMode {
  return (PTT_SCORE_MODES as readonly string[]).includes(raw ?? '') ? raw as PttScoreMode : 'none';
}

export function parsePttScore(raw: string | undefined): number | null {
  const text = (raw ?? '').trim();
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  return n >= 1 && n <= PTT_MAX_SCORE ? n : null;
}

export function pttMinScore(scoreMode: string | undefined, score: string | undefined): number | null {
  const mode = parsePttScoreMode(scoreMode);
  if (mode === 'none') return 0;
  const n = parsePttScore(score);
  if (n === null) return null;
  return mode === 'boo' ? -n : n;
}

export interface PttBoardChoice {
  board: string;
  cls: string;
  title: string;
}

export interface PttBoardPreviewRequest {
  board: string;
  keyword: string;
  scoreMode: string;
  score: string;
  slot: string;
}

export interface PttBoardPreviewItem {
  title: string;
  link: string;
  score: string;
  date: string;
}

export type PttBoardPreviewResult =
  | { status: 'items'; items: PttBoardPreviewItem[]; url: string }
  | { status: 'empty'; url: string }
  | { status: 'error'; message: string }
  | { status: 'cancelled' };
