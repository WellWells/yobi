import { createHash } from 'node:crypto';
import { isBuiltinFlowId } from '../../shared/builtinFlows';
import { compactPreview } from '../../shared/textBudget';
import type { FlowDefinition, FlowExecutionResult } from '../../shared/types';
import { config } from '../config';
import { sendLog, sendWebNotification } from '../helpers';
import { getLangCache, localizeUserFacingError, t } from '../i18n';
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

export function notifyRunOutcome(
  streaks: FailureStreaks,
  flow: FlowDefinition,
  result: FlowExecutionResult,
  deleted: boolean,
  fire: TriggerFire | undefined,
): void {
  if (result.aborted) return;
  const strings = getLangCache();
  const builtin = isBuiltinFlowId(flow.id);
  const noticeId = builtin ? undefined : flowNoticeId(flow.id);
  if (deleted) {
    streaks.clear(flow.id);
    sendWebNotification(
      t(strings, 'notify.flow.deletedAfterRun.title'),
      t(strings, 'notify.flow.deletedAfterRun.body', { flow: flow.name }),
      'success',
      undefined,
      noticeId,
    );
    return;
  }
  const softFailures = result.softFailures ?? 0;
  if (result.success && softFailures > 0) {
    streaks.clear(flow.id);
    if (!config.notifyEvents.flowFailure && !config.notifyEvents.flowSuccess) return;
    sendWebNotification(
      t(strings, 'notify.flow.partial.title'),
      t(strings, 'notify.flow.partial.body', {
        flow: flow.name,
        count: String(softFailures),
        error: compactPreview(result.softFailureError ?? '', 90),
      }),
      'warning',
      undefined,
      noticeId,
    );
  } else if (result.success) {
    const failedRuns = streaks.succeeded(flow.id);
    if (failedRuns > 0 && config.notifyEvents.flowFailure) {
      sendWebNotification(
        t(strings, 'notify.flow.recovered.title'),
        t(strings, 'notify.flow.recovered.body', { flow: flow.name, count: String(failedRuns) }),
        'success',
        undefined,
        noticeId,
      );
    } else if (config.notifyEvents.flowSuccess) {
      sendWebNotification(
        t(strings, 'notify.flow.success.title'),
        t(strings, 'notify.flow.success.body', { flow: flow.name }),
        'success',
        undefined,
        noticeId,
      );
    }
  } else if (config.notifyEvents.flowFailure && config.notifyOnComplete) {
    const message = result.displayError ?? localizeUserFacingError(result.error ?? '', strings);
    if (!builtin && !streaks.failed(flow.id, message, startedOnItsOwn(fire))) {
      sendLog(`🔕 [Flow] "${flow.name}" failed the same way again — not notified`);
      return;
    }
    sendWebNotification(
      t(strings, 'notify.flow.failure.title'),
      t(strings, 'notify.flow.failure.body', { flow: flow.name, error: compactPreview(message, 90) }),
      'error',
      undefined,
      noticeId,
    );
  }
}

export function notifyOnceInterrupted(flow: FlowDefinition): void {
  const strings = getLangCache();
  sendWebNotification(
    t(strings, 'notify.flow.onceInterrupted.title'),
    t(strings, 'notify.flow.onceInterrupted.body', { flow: flow.name }),
    'error',
    undefined,
    flowNoticeId(flow.id),
  );
}
