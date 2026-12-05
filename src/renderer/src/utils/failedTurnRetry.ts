import { isDesktopBuiltinFlowId } from '../../../shared/builtinFlows';
import { BUILTIN_AGENT_COMMAND } from '../../../shared/types';
import type { AgentRunSummary } from '../../../shared/types';

export interface FailedTurnRetry {
  turnIndex: number;
  prompt: string;
  attachments: string[];
  runId?: string;
  command?: string;
}

export type RetryRoute =
  | { kind: 'resume'; run: AgentRunSummary }
  | { kind: 'builtin'; flowId: string }
  | { kind: 'commandLine' }
  | { kind: 'message' };

export function retryRouteFor(retry: FailedTurnRetry, resumable: readonly AgentRunSummary[]): RetryRoute {
  const run = retry.runId ? resumable.find((entry) => entry.runId === retry.runId) : undefined;
  if (run) return { kind: 'resume', run };
  if (retry.command && isDesktopBuiltinFlowId(retry.command)) return { kind: 'builtin', flowId: retry.command };
  const typedCommand = retry.command && !retry.runId && retry.command !== BUILTIN_AGENT_COMMAND && retry.prompt.startsWith('/');
  return typedCommand ? { kind: 'commandLine' } : { kind: 'message' };
}

export function retryUsesComposerModel(route: RetryRoute): boolean {
  return route.kind === 'resume' || route.kind === 'message';
}
