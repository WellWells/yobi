import { asRecord, boundaryForRisk, confirmForRisk, embeddedError, failedResult, parseJsonValue } from '../toolContracts';
import type { Args, DescribedRow, Fact, InterpretedResult, LedgerView, ToolContract, ToolRisk } from '../toolContracts';
import {
  accountKey, accountRows, digest16, errorMessage, escapeText, extractSendFacts, isDryRun, recipientRow, shownLine, shownList, str,
} from './lineContractParts';

type PollTool = 'line_add_poll' | 'line_vote_poll' | 'line_change_poll' | 'line_delete_poll';

const POLL_FACT = 'line_poll_target';

function choicesOf(args: Args): string[] {
  const value = args.choices;
  const list = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
  return list.map((entry) => (typeof entry === 'number' ? String(entry) : str(entry)).trim()).filter(Boolean);
}

function idOf(args: Args): string {
  return str(args.id) || str(args.poll_id);
}

function withTo(args: Args): Args {
  return { ...args, to: str(args.to) || str(args.chat) || str(args.chat_id) };
}

function targetKey(tool: PollTool, args: Args): string {
  const to = str(args.to);
  const choices = digest16(choicesOf(args).join('\n'));
  switch (tool) {
    case 'line_add_poll':
      return `${tool}:${to}:${digest16(str(args.title))}:${choices}`;
    case 'line_vote_poll':
      return `${tool}:${to}:${idOf(args)}:${choices}`;
    case 'line_change_poll': {
      const fields = ['title', 'images', 'multiple', 'anonymous', 'allow_add', 'deadline'].map((name) => JSON.stringify(args[name] ?? null));
      return `${tool}:${to}:${idOf(args)}:${str(args.action)}:${choices}:${digest16(fields.join('\n'))}`;
    }
    default:
      return `${tool}:${to}:${idOf(args)}`;
  }
}

function extractFacts(tool: PollTool, args: Args, text: string): Fact[] {
  const facts = extractSendFacts(args, text);
  const plan = asRecord(parseJsonValue(text));
  if (!plan) return facts;
  const choices = Array.isArray(plan.choices) ? shownList(plan.choices.map((c) => str(c)).filter(Boolean)) : '';
  if (!str(plan.title) && !choices) return facts;
  return [...facts, { kind: POLL_FACT, key: targetKey(tool, args), fields: { title: str(plan.title), choices }, source: 'tool' }];
}

function actionRow(tool: PollTool, args: Args): DescribedRow {
  switch (tool) {
    case 'line_add_poll':
      return { key: 'action', value: 'make a poll in a LINE group', valueKey: 'agent.mcp.confirm.action.addPollLine' };
    case 'line_vote_poll':
      return { key: 'action', value: 'vote in a LINE poll', valueKey: 'agent.mcp.confirm.action.votePollLine' };
    case 'line_delete_poll':
      return { key: 'action', value: 'delete a LINE poll', valueKey: 'agent.mcp.confirm.action.deletePollLine' };
    default:
      switch (str(args.action)) {
        case 'add_choice':
          return { key: 'action', value: 'add choices to a LINE poll', valueKey: 'agent.mcp.confirm.action.addPollChoiceLine' };
        case 'edit':
          return { key: 'action', value: 'edit your LINE poll', valueKey: 'agent.mcp.confirm.action.editPollLine' };
        case 'share':
          return { key: 'action', value: 'post a LINE poll in the chat again', valueKey: 'agent.mcp.confirm.action.sharePollLine' };
        case 'close':
          return { key: 'action', value: 'close your LINE poll', valueKey: 'agent.mcp.confirm.action.closePollLine' };
        default:
          return { key: 'action', value: 'change a LINE poll', valueKey: 'agent.mcp.confirm.action.changePollLine' };
      }
  }
}

function photoRows(args: Args, choices: readonly string[]): DescribedRow[] {
  const images = asRecord(args.images);
  if (!images) return [];
  const lines = Object.entries(images)
    .flatMap(([key, file]) => (typeof file === 'string' && file.trim() ? [{ n: /^[1-9]\d*$/.test(key.trim()) ? Number(key.trim()) : 0, key, file: file.trim() }] : []))
    .sort((a, b) => a.n - b.n)
    .map(({ n, key, file }) => `${choices[n - 1] ?? key.trim()}: ${file}`);
  return lines.length > 0 ? [{ key: 'photos', value: shownList(lines) }] : [];
}

const EDIT_SETTINGS = [
  { name: 'multiple', on: 'agent.mcp.confirm.linePollMultipleOn', off: 'agent.mcp.confirm.linePollMultipleOff' },
  { name: 'anonymous', on: 'agent.mcp.confirm.linePollAnonymousOn', off: 'agent.mcp.confirm.linePollAnonymousOff' },
  { name: 'allow_add', on: 'agent.mcp.confirm.linePollAllowAddOn', off: 'agent.mcp.confirm.linePollAllowAddOff' },
] as const;

function settingRows(args: Args): DescribedRow[] {
  const rows: DescribedRow[] = EDIT_SETTINGS.flatMap(({ name, on, off }): DescribedRow[] => {
    const value = args[name];
    if (typeof value !== 'boolean') return [];
    return [{ key: 'settings', value: `${name}: ${value ? 'on' : 'off'}`, valueKey: value ? on : off }];
  });
  const deadline = str(args.deadline).trim();
  if (deadline.toLowerCase() === 'none') return [...rows, { key: 'settings', value: 'no deadline', valueKey: 'agent.mcp.confirm.linePollNoDeadline' }];
  if (!deadline) return rows;
  const time = shownLine(deadline);
  return [...rows, { key: 'settings', value: time, valueKey: 'agent.mcp.confirm.linePollDeadline', vars: { time } }];
}

function contentRows(tool: PollTool, args: Args, ledger: LedgerView): DescribedRow[] {
  const choices = choicesOf(args);
  if (tool === 'line_add_poll') {
    return [{ key: 'content', value: shownLine(str(args.title)) }, ...(choices.length > 0 ? [{ key: 'items' as const, value: shownList(choices) }] : []), ...photoRows(args, choices)];
  }
  const known = ledger.fact(POLL_FACT, targetKey(tool, args))?.fields;
  const id = escapeText(idOf(args));
  const byId: DescribedRow = { key: 'content', value: id, valueKey: 'agent.mcp.confirm.linePollId', vars: { id } };
  const edit = tool === 'line_change_poll' && str(args.action) === 'edit';
  const retitled = edit && str(args.title) !== '';
  const poll: DescribedRow[] = retitled
    ? [{ ...byId, key: 'previous' }, { key: 'content', value: shownLine(str(args.title)) }]
    : [known?.title ? { key: 'content', value: shownLine(known.title) } : byId];
  const items = tool === 'line_vote_poll' && known?.choices ? known.choices : shownList(choices);
  return [
    ...poll,
    ...(items ? [{ key: 'items' as const, value: items }] : []),
    ...(tool === 'line_change_poll' ? photoRows(args, choices) : []),
    ...(edit ? settingRows(args) : []),
  ];
}

function interpretWrite(tool: PollTool, text: string, isError: boolean): InterpretedResult {
  if (isError) return failedResult(errorMessage(text), tool);
  const plan = asRecord(parseJsonValue(text));
  if (plan?.dry_run === true) return { outcome: 'succeeded', summary: 'previewed; nothing was changed' };
  const embedded = embeddedError(text);
  if (embedded) return failedResult(embedded, tool);
  if (plan?.sent === true) return { outcome: 'succeeded', summary: 'LINE did it; do not repeat it' };
  return { outcome: 'succeeded', summary: '' };
}

const TITLE_KEYS: Readonly<Record<PollTool, string>> = {
  line_add_poll: 'agent.tool.line.addPoll',
  line_vote_poll: 'agent.tool.line.votePoll',
  line_change_poll: 'agent.tool.line.changePoll',
  line_delete_poll: 'agent.tool.line.deletePoll',
};

function pollContract(tool: PollTool): ToolContract {
  const realRisk: ToolRisk = tool === 'line_delete_poll' ? 'destructive' : 'external';
  const risk = (args: Args): ToolRisk => (isDryRun(args) ? 'read' : realRisk);
  return {
    risk,
    boundary: (args) => boundaryForRisk(risk(args)),
    confirm: (args) => confirmForRisk(risk(args)),
    interpret: (text, isError) => interpretWrite(tool, text, isError),
    targetKey: (raw) => accountKey(raw, targetKey(tool, withTo(raw))),
    extractFacts: (args, text) => (isDryRun(args) ? extractFacts(tool, withTo(args), text) : []),
    describe: (raw, ledger): DescribedRow[] => {
      const args = withTo(raw);
      return [actionRow(tool, args), ...accountRows(args), recipientRow(args, ledger), ...contentRows(tool, args, ledger)];
    },
    label: (args) => `${actionRow(tool, args).value} in ${str(withTo(args).to)}`,
    titleKey: TITLE_KEYS[tool],
  };
}

export const LINE_POLL_CONTRACTS: Readonly<Record<string, ToolContract>> = {
  line_add_poll: pollContract('line_add_poll'),
  line_vote_poll: pollContract('line_vote_poll'),
  line_change_poll: pollContract('line_change_poll'),
  line_delete_poll: pollContract('line_delete_poll'),
};
