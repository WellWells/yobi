import { AsyncResource } from 'node:async_hooks';
import { sendLog } from '../../helpers';
import { currentScopeTokens } from '../../tokenMeter';
import type { RunSetup } from './agentRunSetup';
import type { RunState } from './agentRunState';

interface RunTokens {
  spent: () => number | null;
  overBudget: () => boolean;
  overCeiling: () => boolean;
}

export function runTokens({ options, lean, readOnly }: RunSetup, state: RunState): RunTokens {
  let budgetWarned = false;
  const scopeTokens = AsyncResource.bind((): number | null => {
    if (!lean) return null;
    const used = currentScopeTokens();
    return used ? used.input + used.output : null;
  });
  const spent = (): number | null => (lean ? (options.treeTokens?.() ?? scopeTokens()) : null);
  const subagentBaseline = readOnly && lean && !options.treeTokens ? scopeTokens() : null;
  const ownShare = (total: number): number | null => {
    if (!readOnly || !lean) return null;
    if (options.treeTokens) return scopeTokens();
    return subagentBaseline === null ? null : total - subagentBaseline;
  };
  const overBudget = (): boolean => {
    const total = spent();
    if (total === null) return false;
    const own = ownShare(total);
    const overOwn = own !== null && own >= state.byok.subagentTokenBudget;
    if (total < state.byok.tokenBudget && !overOwn) return false;
    if (!budgetWarned) {
      budgetWarned = true;
      sendLog(total < state.byok.tokenBudget
        ? `⚠️ /agent subagent reached its ${state.byok.subagentTokenBudget} token share (${own} spent) — answering with what it has`
        : `⚠️ /agent reached its ${state.byok.tokenBudget} token budget (${total} spent) — answering with what it has`);
    }
    return true;
  };
  const overCeiling = (): boolean => {
    const total = spent();
    return total !== null && total >= state.byok.tokenCeiling;
  };
  return { spent, overBudget, overCeiling };
}
