import { failedResult } from '../toolContracts';
import type { ActionBoundary, Args, DescribedRow, InterpretedResult, ToolContract } from '../toolContracts';
import { errorMessage, escapeText, str } from './lineContractParts';

function reversible(tool: string, what: string, titleKey: string, target: (args: Args) => string, boundary: ActionBoundary | null): ToolContract {
  return {
    risk: () => 'reversible',
    boundary: () => boundary,
    confirm: () => 'never',
    interpret: (text, isError): InterpretedResult => (isError ? failedResult(errorMessage(text), tool) : { outcome: 'succeeded', summary: '' }),
    targetKey: (args) => `${tool}:${target(args)}`,
    describe: (args): DescribedRow[] => [{ key: 'action', value: what }, { key: 'target', value: escapeText(target(args)) }],
    label: (args) => `${what}: ${target(args)}`,
    titleKey,
  };
}

export const LINE_ACCOUNT_CONTRACTS: Readonly<Record<string, ToolContract>> = {
  line_switch_account: reversible('line_switch_account', 'switch the LINE accounts later requests cover', 'agent.tool.line.switchAccount', (args) => str(args.account), 'modify'),
  line_sync: reversible('line_sync', 'sync LINE accounts signed in from Yobi', 'agent.tool.line.sync', (args) => str(args.account) || 'every account in scope', null),
};
