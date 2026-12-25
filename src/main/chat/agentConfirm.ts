import { markAnswer } from '../flow/agent/agentAccessLog';
import type { BrowserWindow } from 'electron';
import { config } from '../config';
import { connectorTitle, findBuiltinConnector } from '../../shared/builtinConnectors';
import { isWriteAutoApproved } from '../flow/agent/mcpTools';
import { sendLog } from '../helpers';
import { t } from '../i18n';
import { getMcpRegistry } from '../mcp';
import type { AgentConfirmRequest, McpConfirmRequest, ShellConfirmRequest } from '../flow/agent/agentEngine';
import type { ConfirmReview } from '../flow/agent/confirmReview';
import { BOT_QUESTION_TEXT_MAX, SHELL_COMMAND_MAX, fencedCommand, questionOverflow, writeOutUnseen } from '../flow/agent/shellApproval';
import { expandableQuote } from '../../shared/expandableQuote';
import type { ShellApprovalText } from '../flow/agent/shellApproval';
import type { FlowWriteConfirmRequest } from '../flow/agent/agentBuiltins';
import { toolDisplayName } from '../flow/agent/actionOutcome';
import { askBrowser, askRenderer, type AgentConfirmAnswer } from './agentConfirmBridge';
import type { WebCaller } from '../webClient/webCaller';
import { markRedirected, markUnanswered } from '../flow/agent/confirmUnanswered';
import type { CommandOrigin } from './commandOrigin';
import { addTrustedShellCommands } from './trustedCommands';
import { trustedCommandLabel } from '../../shared/trustedCommands';
import type { PlainCommandFacts } from '../flow/agent/shellTrust';
import type { AgentConfirmRequestData, AgentConfirmRow, BotPlatform } from '../../shared/types';

type Strings = Record<string, string>;
type GetWin = () => BrowserWindow | null;
type Ask = (request: AgentConfirmRequestData, review?: ConfirmReview) => Promise<AgentConfirmAnswer>;

function approved(req: object, choice: AgentConfirmAnswer): boolean {
  if (choice === 'unanswered') markUnanswered(req);
  if (choice === 'redirected') markRedirected(req);
  return choice === 'approve' || choice === 'approveAlways';
}

function actionName(req: McpConfirmRequest, strings: Strings): string {
  return toolDisplayName({ serverId: req.serverId, tool: req.toolName, title: req.toolTitle }, (key, vars) => t(strings, key, vars));
}

function connectorName(req: McpConfirmRequest, strings: Strings): string {
  return connectorTitle({ id: req.serverId, name: req.serverName }, (key) => t(strings, key));
}

const ARGS_PREVIEW_LIMIT = 8_000;

async function confirmMcpWrite(
  req: McpConfirmRequest,
  ask: Ask,
  strings: Strings,
  origin: CommandOrigin,
  fromBrowser: boolean,
): Promise<boolean> {
  if (origin === 'bot') {
    markAnswer(req, 'account');
    sendLog(`🔒 [Agent] ${req.serverName}: ${req.toolName} — ${t(strings, 'agent.mcp.confirm.botDenied')}`);
    return false;
  }
  if (!req.forceAsk && isWriteAutoApproved(config.mcpServers, req.serverId)) {
    markAnswer(req, 'always_allow');
    sendLog(`🔓 [Agent] ${req.serverName}: ${req.toolName} — ${t(strings, 'agent.mcp.confirm.autoApproved')}`);
    return true;
  }

  const allowAlways = !req.forceAsk && !fromBrowser && !findBuiltinConnector(req.serverId);
  const choice = await ask({
    kind: 'mcp',
    serverName: connectorName(req, strings),
    action: actionName(req, strings),
    argsPreview: `${req.toolName}\n${readableArgs(req.args)}`.trim(),
    ...(req.summary ? { summary: req.summary } : {}),
    ...(req.rows?.length ? { rows: req.rows.map((row) => ({ ...row })) } : {}),
    allowAlways,
    danger: req.risk === 'external' || req.risk === 'destructive',
  }, req.review);

  if (choice === 'approveAlways' && allowAlways) {
    getMcpRegistry()?.setAutoApproveWrites(req.serverId, true);
  }
  return approved(req, choice);
}

async function confirmFlowWrite(
  req: FlowWriteConfirmRequest,
  ask: Ask,
  strings: Strings,
  origin: CommandOrigin,
): Promise<boolean> {
  if (origin === 'bot') {
    markAnswer(req, 'account');
    sendLog(`🔒 [Agent] ${req.flowName} — ${t(strings, 'agent.flow.confirm.botDenied')}`);
    return false;
  }

  const choice = await ask({
    kind: 'flow',
    flowName: req.flowName,
    stepTypes: req.stepTypes,
    sensitiveTypes: req.sensitiveTypes,
    ...(req.edit ? { edit: req.edit } : {}),
    ...(req.recipients?.length ? { recipients: req.recipients } : {}),
    ...(req.runAt ? { runAt: req.runAt } : {}),
  });
  return approved(req, choice);
}

async function confirmShell(
  req: ShellConfirmRequest,
  ask: Ask,
  strings: Strings,
  origin: CommandOrigin,
): Promise<boolean> {
  if (origin === 'bot') {
    markAnswer(req, 'account');
    sendLog(`\u{1F512} [Agent] shell — ${t(strings, 'agent.shell.confirm.botDenied')}`);
    return false;
  }
  if (req.command.length > SHELL_COMMAND_MAX) {
    markAnswer(req, 'too_long');
    sendLog(`\u{1F512} [Agent] shell: refused a ${req.command.length}-character command`);
    return false;
  }
  const rows = shellRows(req.facts, req.skill);
  const choice = await ask({
    kind: 'shell',
    command: req.command,
    interpreter: req.interpreter,
    cwd: req.cwd,
    ...(req.summary ? { summary: req.summary } : {}),
    ...(rows.length > 0 ? { rows } : {}),
    ...(req.trust?.length ? { alwaysFor: req.trust.map(trustedCommandLabel) } : {}),
    ...(req.oneTimeAction ? { oneTimeAction: req.oneTimeAction } : {}),
  });

  if (choice === 'approveAlways' && req.trust?.length) addTrustedShellCommands(req.trust);
  return approved(req, choice);
}

export function shellRows(facts: PlainCommandFacts | undefined, skill: string | undefined): AgentConfirmRow[] {
  return [
    { key: 'program', value: facts?.programs.join(' · ') ?? '' },
    { key: 'action', value: facts?.verbs.join(' · ') ?? '' },
    { key: 'files', value: facts?.files.join('\n') ?? '' },
    { key: 'skill', value: skill ?? '' },
  ].filter((row) => row.value !== '');
}

function interpreterLabel(interpreter: string): string {
  if (/^powershell(\.exe)?$/i.test(interpreter)) return 'PowerShell';
  if (/^cmd(\.exe)?$/i.test(interpreter)) return 'cmd';
  return interpreter;
}

export function shellApprovalText(req: ShellConfirmRequest, strings: Strings): ShellApprovalText {
  const lead = t(strings, 'agent.shell.approve.question', { shell: interpreterLabel(req.interpreter) });
  const run = t(strings, 'agent.shell.approve.run');
  const cancel = t(strings, 'agent.shell.approve.cancel');
  const question = `${lead}\n\n${fencedCommand(req.command)}`;
  if (req.oneTimeAction) {
    return { question: `${question}\n\n${t(strings, 'agent.shell.oneTimeHint', { action: req.oneTimeAction })}`, choices: [run, cancel] };
  }
  if (!req.trust?.length) return { question, choices: [run, cancel] };
  const what = req.trust.map(trustedCommandLabel).join(', ');
  return {
    question: `${question}\n\n${t(strings, 'agent.shell.approve.alwaysHint', { what })}`,
    choices: [run, t(strings, 'agent.shell.approve.always'), cancel],
  };
}

interface Line { name: string; value: string; fixed?: boolean }

function argLine(key: string, value: string): Line {
  return { name: writeOutUnseen(key).replace(/^>/, '\\>'), value: writeOutUnseen(value) };
}

function flattenArg(value: unknown, key: string, out: Line[]): void {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) out.push(argLine(key, '{}'));
    for (const [inner, innerValue] of entries) flattenArg(innerValue, key ? `${key}.${inner}` : inner, out);
    return;
  }
  if (Array.isArray(value)) {
    const plain = value.every((item) => item === null || typeof item !== 'object');
    out.push(argLine(key, plain ? value.map(String).join(', ') : JSON.stringify(value)));
    return;
  }
  out.push(argLine(key, String(value)));
}

function argLines(args: Record<string, unknown>): Line[] {
  const lines: Line[] = [];
  flattenArg(args, '', lines);
  return lines;
}

const shownLines = (lines: readonly Line[]): string => lines.map(({ name, value }) => `${name}: ${value}`).join('\n');

export function readableArgs(args: Record<string, unknown>): string {
  const text = shownLines(argLines(args));
  return text.length > ARGS_PREVIEW_LIMIT ? `${text.slice(0, ARGS_PREVIEW_LIMIT)}…` : text;
}

function cutTo(lines: readonly Line[], most: number): { lines: Line[]; hidden: number } {
  let hidden = 0;
  const cut = lines.map((line) => {
    if (line.fixed || line.value.length <= most) return line;
    const kept = line.value.slice(0, most).replace(/[\uD800-\uDBFF]$/, '');
    hidden += [...line.value.slice(kept.length)].length;
    return { ...line, value: `${kept}…` };
  });
  return { lines: cut, hidden };
}

function rowValue(key: string, value: string): string {
  return key === 'items' || key === 'photos' || key === 'people' ? value.split('\n').map(writeOutUnseen).join('\n') : writeOutUnseen(value);
}

export function connectorApprovalText(req: McpConfirmRequest, strings: Strings, bot?: BotPlatform): ShellApprovalText {
  const action = actionName(req, strings);
  const rows = (req.rows ?? []).map((row): Line => ({
    name: t(strings, `agent.mcp.confirm.row.${row.key}`),
    ...(row.valueKey ? { value: t(strings, row.valueKey, row.vars), fixed: true } : { value: rowValue(row.key, row.value) }),
  }));
  const danger = req.risk === 'external' || req.risk === 'destructive';
  const readable = Boolean(req.summary) || (req.rows ?? []).some(({ key }) => key !== 'sensitive');
  const choices: [string, string] = [t(strings, 'agent.mcp.approve.run'), t(strings, 'agent.mcp.approve.cancel')];
  const ask = (shownRows: readonly Line[], args: string, hidden: number): string => [
    t(strings, 'agent.mcp.approve.question', { server: connectorName(req, strings) }),
    ...(req.summary ? [req.summary] : []),
    [t(strings, 'agent.mcp.approve.operation', { action }), ...(shownRows.length > 0 ? [shownLines(shownRows)] : [])].join('\n'),
    ...(hidden > 0 ? [t(strings, 'agent.mcp.approve.notShown', { count: String(hidden) })] : []),
    ...(danger ? [t(strings, 'agent.mcp.approve.danger')] : []),
    ...(args ? [readable ? expandableQuote(`${t(strings, 'agent.mcp.approve.details')}\n${args}`) : args] : []),
  ].join('\n\n');
  const fits = (question: string): boolean => questionOverflow({ question, choices }, bot) <= 0;

  const args = argLines(req.args);
  const whole = ask(rows, shownLines(args), 0);
  if (fits(whole)) return { question: whole, choices };
  const rest = args.filter((line) => !rows.some((row) => !row.fixed && row.value === line.value));
  const cutAt = (below: readonly Line[], most: number): string => {
    const above = cutTo(rows, most);
    const under = cutTo(below, most);
    return ask(above.lines, shownLines(under.lines), above.hidden + under.hidden);
  };
  const below = fits(cutAt(rest, 0)) ? rest : [{ name: t(strings, 'agent.mcp.approve.details'), value: shownLines(rest) }];
  let low = 0;
  let high = BOT_QUESTION_TEXT_MAX;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (fits(cutAt(below, middle))) low = middle;
    else high = middle - 1;
  }
  return { question: cutAt(below, low), choices };
}

export function buildAgentConfirm(
  getMainWin: GetWin,
  strings: Strings,
  origin: CommandOrigin,
  runId?: string,
  web?: WebCaller,
): (req: AgentConfirmRequest) => Promise<boolean> {
  const ask: Ask = (request, review) => (web ? askBrowser(web, request, runId, review) : askRenderer(getMainWin(), request, runId, review));
  return async (req) => {
    switch (req.kind) {
      case 'flow':
        return confirmFlowWrite(req, ask, strings, origin);
      case 'shell':
        return confirmShell(req, ask, strings, origin);
      default:
        return confirmMcpWrite(req, ask, strings, origin, web !== undefined);
    }
  };
}
