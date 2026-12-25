import type { AgentRunState } from '../../shared/types';
import { localizeUserFacingError, t } from '../i18n';
import { getProviderLabel } from '../providers';
import { withWriteFailureNotice, writesAllFailed } from '../flow/agent/writeOutcome';
import { buildActionFooter, toolDisplayName, unsettledLines, withActionFooter } from '../flow/agent/actionOutcome';
import { completionNotice, unreadPageAsked, withCompletionNotice } from '../flow/agent/completion';
import { withSourcesSection } from '../flow/agent/agentCitations';
import { connectorTitle } from '../../shared/builtinConnectors';
import type { ConnectorRef } from '../../shared/builtinConnectors';
import { recapWithResult } from '../../shared/recap';
import { researchLabel } from '../../shared/researchIntent';
import { wasMade } from '../flow/agent/evidenceLedger';
import type { ActionRecord } from '../flow/agent/evidenceLedger';
import { AgentRunError, AgentScopeError, isAllowedTool } from '../flow/agent/agentTools';
import { isBuiltinTool } from '../flow/agent/agentBuiltins';
import type { AgentBuiltinTool } from '../flow/agent/agentBuiltins';
import type { AgentRunFailure, AgentScopeFailure } from '../flow/agent/agentTools';
import type { AgentProgress, AgentRunResult } from '../flow/agent/agentEngine';
import type { Strings } from './agentRunRequest';

const SCOPE_ERROR_KEYS: Record<AgentScopeFailure, string> = {
  'not-connected': 'mcp.command.notConnected',
  'no-room': 'mcp.command.noRoom',
};

const RUN_ERROR_KEYS: Record<AgentRunFailure, string> = {
  invalid_output: 'agent.error.incomplete',
  step_limit: 'agent.error.stepLimit',
  stale_provider: 'agent.error.staleProvider',
};

export function agentFailureText(err: unknown, strings: Strings, command: string, providerUrl: string): string {
  if (err instanceof AgentScopeError) return t(strings, SCOPE_ERROR_KEYS[err.reason], { command });
  if (err instanceof AgentRunError) {
    return t(strings, RUN_ERROR_KEYS[err.reason], { provider: err.provider || getProviderLabel(providerUrl) });
  }
  return localizeUserFacingError(err instanceof Error ? err.message : String(err), strings);
}

function noticeIn(strings: Strings): (key: string, vars: Record<string, string>) => string {
  return (key, vars) => t(strings, key, vars.detail === undefined ? vars : { ...vars, detail: localizeUserFacingError(vars.detail, strings) });
}

export function changesMade(actions: NonNullable<AgentRunState['evidence']>['actions'] | undefined, strings: Record<string, string>): string[] {
  const translate = noticeIn(strings);
  return ((actions ?? []) as ActionRecord[])
    .filter(wasMade)
    .flatMap((action) => {
      const [, ...lines] = buildActionFooter([action], translate).split('\n');
      return lines.length > 0 ? lines : [`- ${translate('agent.outcome.madeBeforeStop', { tool: toolDisplayName(action, translate) })}`];
    });
}

export function finishedAnswerText(
  answer: string,
  outcome: Pick<Extract<AgentRunResult, { kind: 'answer' }>, 'sources' | 'completion' | 'writes'>,
  actions: readonly ActionRecord[],
  state: Pick<AgentRunState, 'goal' | 'turns'>,
  strings: Strings,
): string {
  const footer = buildActionFooter(actions, noticeIn(strings));
  const sourced = withSourcesSection(answer, outcome.sources, t(strings, 'search.output.sources'));
  const unread = unreadPageAsked(state.goal, state.turns, outcome.completion);
  const answered = withCompletionNotice(sourced, unread
    ? t(strings, 'agent.page.needsSignIn', { url: unread })
    : completionNotice(outcome.completion, (key, vars) => t(strings, key, vars)));
  return writesAllFailed(outcome.writes) && !footer
    ? withWriteFailureNotice(
      answered,
      outcome.writes,
      t(strings, 'agent.writes.allFailed', { count: String(outcome.writes.attempted) }),
    )
    : withActionFooter(answered, footer);
}

export function finishedRecap(
  recap: string | null,
  outcome: Pick<Extract<AgentRunResult, { kind: 'answer' }>, 'writes'>,
  actions: readonly ActionRecord[],
  strings: Strings,
): string | null {
  if (!recap) return recap;
  const lines = unsettledLines(actions, noticeIn(strings));
  if (lines.length === 0 && writesAllFailed(outcome.writes)) {
    lines.push(t(strings, 'agent.writes.allFailed', { count: String(outcome.writes.attempted) }));
  }
  return lines.length > 0
    ? recapWithResult(recap, t(strings, 'chat.recap.actualResult', { result: lines.join(t(strings, 'chat.recap.resultSeparator')) }))
    : recap;
}

const BUILTIN_PROGRESS_KEYS: Record<AgentBuiltinTool, string> = {
  assess_flow: 'agent.progress.assessFlow',
  build_flow: 'agent.progress.buildFlow',
  edit_flow: 'agent.progress.editFlow',
  run_flow: 'agent.progress.runFlow',
  delegate: 'agent.progress.delegate',
  draw_image: 'agent.progress.drawImage',
  image_search: 'agent.progress.imageSearch',
  agoda_reviews: 'agent.progress.agodaReviews',
  export_file: 'agent.progress.exportFile',
  use_skill: 'agent.progress.useSkill',
  movie_info: 'agent.progress.movieInfo',
  price_search: 'agent.progress.priceSearch',
  ai_usage: 'agent.progress.aiUsage',
  kb_search: 'agent.progress.kbSearch',
  statute: 'agent.progress.statute',
  court_search: 'agent.progress.courtSearch',
  court_read: 'agent.progress.courtRead',
  legal_source: 'agent.progress.legalSource',
};

export function progressText(progress: AgentProgress, strings: Strings): string {
  const title = (server: ConnectorRef): string => connectorTitle(server, (key) => t(strings, key));
  if (progress.stage === 'connecting') {
    return t(strings, 'agent.progress.connecting', { server: progress.servers.map(title).join(t(strings, 'common.listSeparator')) });
  }
  if (progress.stage !== 'tool') return t(strings, 'agent.progress.thinking');
  if (progress.server) return t(strings, 'agent.progress.tool', { tool: title(progress.server) });
  if (isBuiltinTool(progress.tool)) return t(strings, BUILTIN_PROGRESS_KEYS[progress.tool]);
  if (!isAllowedTool(progress.tool)) return t(strings, 'agent.progress.connector');
  const research = progress.tool === 'research' ? researchLabel(progress.depth, (key) => t(strings, key)) : null;
  return t(strings, 'agent.progress.tool', { tool: research ?? t(strings, `flow.skill.${progress.tool}`) });
}
