import { AsyncLocalStorage } from 'node:async_hooks';
import type { BotRights } from '../../shared/botPermissions';

export type BotWorkEnd = 'stopped' | 'revoked';

export interface BotStanding {
  rights: BotRights;
  paired: boolean;
  owner: boolean;
  admin: boolean;
  flowAdmin: boolean;
}

export type BotWorkCheck = (now: BotStanding) => boolean;

export const mayStillChat: BotWorkCheck = ({ rights }) => rights.chat;

export const mayStillUseBot: BotWorkCheck = ({ rights }) => rights.chat || rights.download || rights.analyze;

export const mayStillSendMedia: BotWorkCheck = ({ rights, paired }) => paired && rights.chat;

const conversationsLeft = new Map<string, number>();

export function currentConversation(key: string): number {
  return conversationsLeft.get(key) ?? 0;
}

export function leaveConversation(key: string): void {
  conversationsLeft.set(key, currentConversation(key) + 1);
}

export function isCurrentConversation(key: string, asked: number | undefined): boolean {
  return asked === undefined || asked === currentConversation(key);
}

export interface BotWork {
  readonly conversation: number;
  readonly signal: AbortSignal;
  ended: () => BotWorkEnd | undefined;
  needs: (check: BotWorkCheck) => void;
  standing: () => BotStanding | undefined;
  covered: () => boolean;
  finish: () => void;
}

interface Piece {
  startedAt: number;
  check: BotWorkCheck;
  end: (how: BotWorkEnd) => boolean;
  standing?: BotStanding;
}

const pieces = new Map<string, Set<Piece>>();

export function beginBotWork(key: string, check: BotWorkCheck = mayStillChat): BotWork {
  const controller = new AbortController();
  let ended: BotWorkEnd | undefined;
  const piece: Piece = {
    startedAt: Date.now(),
    check,
    end: (how) => {
      if (ended) return false;
      ended = how;
      controller.abort();
      return true;
    },
  };
  const covered = (): boolean => !piece.standing || piece.check(piece.standing);
  const working = pieces.get(key) ?? new Set<Piece>();
  pieces.set(key, working.add(piece));
  return {
    conversation: currentConversation(key),
    signal: controller.signal,
    ended: () => ended,
    needs: (next) => {
      piece.check = next;
      if (!covered()) piece.end('revoked');
    },
    standing: () => piece.standing,
    covered,
    finish: () => {
      working.delete(piece);
      if (working.size === 0 && pieces.get(key) === working) pieces.delete(key);
    },
  };
}

const running = new AsyncLocalStorage<BotWork>();

export function runAsWork<T>(work: BotWork, fn: () => T): T {
  return running.run(work, fn);
}

export function standingNow(): BotStanding | undefined {
  return running.getStore()?.standing();
}

export function isStillTold(work: BotWork, madeChanges = false): boolean {
  const how = work.ended();
  return !how || (how === 'stopped' && madeChanges && work.covered());
}

export function stopBotWork(key: string, askedAt = Infinity): boolean {
  let stopped = false;
  for (const piece of [...pieces.get(key) ?? []]) {
    if (piece.startedAt <= askedAt && piece.end('stopped')) stopped = true;
  }
  return stopped;
}

export function botWorkKeys(): string[] {
  return [...pieces.keys()];
}

export function reviewBotWork(key: string, now: BotStanding): void {
  for (const piece of [...pieces.get(key) ?? []]) {
    piece.standing = now;
    if (!piece.check(now)) piece.end('revoked');
  }
}
