import { createHash } from 'node:crypto';
import type { TriggerFire } from './flowTriggers';

interface Streak {
  told: string;
  failedRuns: number;
}

export class FailureStreaks {
  private streaks = new Map<string, Streak>();

  failed(flowId: string, message: string, onItsOwn: boolean): boolean {
    const streak = this.streaks.get(flowId);
    if (!onItsOwn) {
      if (streak) {
        streak.told = message;
        streak.failedRuns += 1;
      }
      return true;
    }
    if (streak?.told === message) {
      streak.failedRuns += 1;
      return false;
    }
    this.streaks.set(flowId, { told: message, failedRuns: (streak?.failedRuns ?? 0) + 1 });
    return true;
  }

  succeeded(flowId: string): number {
    const failedRuns = this.streaks.get(flowId)?.failedRuns ?? 0;
    this.streaks.delete(flowId);
    return failedRuns;
  }

  clear(flowId: string): void {
    this.streaks.delete(flowId);
  }
}

export function startedOnItsOwn(fire: TriggerFire | undefined): boolean {
  return Boolean(fire?.schedule || fire?.systemEvent || fire?.file || fire?.message);
}

const NOTICE_ID_MAX = 64;

export function flowNoticeId(flowId: string): string {
  const id = `flow:${flowId}`;
  if (id.length <= NOTICE_ID_MAX) return id;
  return `flow:${createHash('sha256').update(flowId).digest('hex').slice(0, NOTICE_ID_MAX - 5)}`;
}
