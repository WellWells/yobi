import type { MessageRow } from './schema';

export const SQUARE_PAGE_SIZE = 100;

export const SQ_DIR_BACKWARD = 2;

export interface FetchRequest {
  chatMid: string;
  threadMid?: string;
  syncToken?: string;
  continuation?: string;
  limit: number;
  direction?: number;
}

export interface SquareMessage {
  row: MessageRow;
  id: string;
  chatMid: string;
  threadMid: string;
  threadRoot: boolean;
  state: number;
  sender?: string;
  sync?: string;
}

export interface FetchReply {
  messages: SquareMessage[];
  events: number;
  lastEventAt: number;
  syncToken: string;
  continuation: string;
  unsent?: string[];
}

function clip(s: string, n: number): string {
  const runes = [...s];
  return runes.length <= n ? s : `${runes.slice(0, n).join('')}...`;
}

export class SquareError extends Error {
  constructor(readonly app: boolean, readonly code: number, readonly reason: string) {
    super(app
      ? `TApplicationException type ${code}: ${JSON.stringify(clip(reason, 200))}`
      : `SquareException code ${code}, reason ${JSON.stringify(clip(reason, 200))}`);
    this.name = 'SquareError';
  }
}
