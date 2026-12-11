import { saysSentToSignIn } from '../../net/signInPage';
import type { AgentCompletion, AgentTurnRecord } from '../../../shared/types';

export const COMPLETE: AgentCompletion = { status: 'complete' };

export function finishCompletion(done: boolean | undefined, missing: string | undefined, forced: boolean): AgentCompletion {
  if (done !== false) return COMPLETE;
  return { status: 'partial', reason: forced ? 'limit' : 'unfinished', ...(missing ? { missing } : {}) };
}

export function synthesisCompletion(done: boolean | undefined, missing: string | undefined): AgentCompletion {
  if (done === true) return COMPLETE;
  return { status: 'partial', reason: 'limit', ...(missing ? { missing } : {}) };
}

export function completionNotice(
  completion: AgentCompletion | undefined,
  translate: (key: string, vars?: Record<string, string>) => string,
): string | null {
  if (!completion || completion.status === 'complete' || completion.reason !== 'limit') return null;
  return completion.missing
    ? translate('agent.completion.limit', { missing: completion.missing })
    : translate('agent.completion.limitNoDetail');
}

export function unreadPageAsked(
  goal: string,
  turns: readonly Pick<AgentTurnRecord, 'tool' | 'config' | 'observation' | 'status'>[],
  completion: AgentCompletion | undefined,
): string | null {
  if (completion?.status === 'partial') return null;
  const at = turns.findIndex(({ tool, config, observation }) => tool === 'browser'
    && !!config.url && goal.includes(config.url) && saysSentToSignIn(observation));
  if (at < 0 || turns.slice(at + 1).some(({ tool, status }) => tool.startsWith('mcp:') && status === 'ok')) return null;
  return turns[at].config.url;
}

export function withCompletionNotice(answer: string, notice: string | null): string {
  if (!notice?.trim()) return answer;
  const trimmed = answer.trimEnd();
  return trimmed.includes(notice) ? trimmed : `${trimmed}\n\n${notice}`;
}
