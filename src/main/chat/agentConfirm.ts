import type { BrowserWindow } from 'electron';
import { config } from '../config';
import { findBuiltinConnector } from '../../shared/builtinConnectors';
import { isWriteAutoApproved } from '../flow/agent/mcpTools';
import { sendLog } from '../helpers';
import { t } from '../i18n';
import { getMcpRegistry } from '../mcp';
import type { AgentConfirmRequest, McpConfirmRequest, ShellConfirmRequest } from '../flow/agent/agentEngine';
import { SHELL_COMMAND_MAX, fencedCommand, writeOutUnseen } from '../flow/agent/shellApproval';
import { expandableQuote } from '../../shared/expandableQuote';
import type { ShellApprovalText } from '../flow/agent/shellApproval';
import type { FlowWriteConfirmRequest } from '../flow/agent/agentBuiltins';
import { toolDisplayName } from '../flow/agent/actionOutcome';
import { askRenderer, type AgentConfirmAnswer } from './agentConfirmBridge';
import { markRedirected, markUnanswered } from '../flow/agent/confirmUnanswered';
import type { CommandOrigin } from './commandOrigin';
import { addTrustedShellCommands } from './trustedCommands';
import { trustedCommandLabel } from '../../shared/trustedCommands';
import type { PlainCommandFacts } from '../flow/agent/shellTrust';
import type { AgentConfirmRequestData, AgentConfirmRow } from '../../shared/types';

type Strings = Record<string, string>;
type GetWin = () => BrowserWindow | null;
type Ask = (request: AgentConfirmRequestData) => Promise<AgentConfirmAnswer>;

function approved(req: object, choice: AgentConfirmAnswer): boolean {
  if (choice === 'unanswered') markUnanswered(req);
  if (choice === 'redirected') markRedirected(req);
  return choice === 'approve' || choice === 'approveAlways';
}

const ARGS_PREVIEW_LIMIT = 800;

async function confirmMcpWrite(
  req: McpConfirmRequest,
  ask: Ask,
  strings: Strings,
  origin: CommandOrigin,
): Promise<boolean> {
  if (origin === 'bot') {
    sendLog(`🔒 [Agent] ${req.serverName}: ${req.toolName} — ${t(strings, 'agent.mcp.confirm.botDenied')}`);
    return false;
  }
  if (!req.forceAsk && isWriteAutoApproved(config.mcpServers, req.serverId)) {
    sendLog(`🔓 [Agent] ${req.serverName}: ${req.toolName} — ${t(strings, 'agent.mcp.confirm.autoApproved')}`);
    return true;
  }

  const allowAlways = !req.forceAsk && !findBuiltinConnector(req.serverId);
  const choice = await ask({
    kind: 'mcp',
    serverName: req.serverName,
    toolName: req.toolName,
    argsPreview: readableArgs(req.args),
    ...(req.summary ? { summary: req.summary } : {}),
    ...(req.rows?.length ? { rows: req.rows.map((row) => ({ ...row })) } : {}),
    allowAlways,
    danger: req.risk === 'external' || req.risk === 'destructive',
  });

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
    sendLog(`\u{1F512} [Agent] shell — ${t(strings, 'agent.shell.confirm.botDenied')}`);
    return false;
  }
  if (req.command.length > SHELL_COMMAND_MAX) {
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

function argLine(key: string, value: string): string {
  return `${writeOutUnseen(key).replace(/^>/, '\\>')}: ${writeOutUnseen(value)}`;
}

function flattenArg(value: unknown, key: string, out: string[]): void {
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

export function readableArgs(args: Record<string, unknown>): string {
  const lines: string[] = [];
  flattenArg(args, '', lines);
  const text = lines.join('\n');
  return text.length > ARGS_PREVIEW_LIMIT ? `${text.slice(0, ARGS_PREVIEW_LIMIT)}…` : text;
}

function rowValue(key: string, value: string): string {
  return key === 'items' || key === 'photos' ? value.split('\n').map(writeOutUnseen).join('\n') : writeOutUnseen(value);
}

export function connectorApprovalText(req: McpConfirmRequest, strings: Strings): ShellApprovalText {
  const translate = (key: string, vars: Record<string, string>) => t(strings, key, vars);
  const action = toolDisplayName({ serverId: req.serverId, tool: req.toolName, title: req.toolTitle }, translate);
  const rows = (req.rows ?? []).map((row) => `${t(strings, `agent.mcp.confirm.row.${row.key}`)}: ${row.valueKey ? t(strings, row.valueKey, row.vars) : rowValue(row.key, row.value)}`);
  const danger = req.risk === 'external' || req.risk === 'destructive';
  const args = readableArgs(req.args);
  const readable = Boolean(req.summary) || rows.length > 0;
  const blocks = [
    t(strings, 'agent.mcp.approve.question', { server: req.serverName }),
    ...(req.summary ? [req.summary] : []),
    [t(strings, 'agent.mcp.approve.operation', { action }), ...rows].join('\n'),
    ...(danger ? [t(strings, 'agent.mcp.approve.danger')] : []),
    ...(args ? [readable ? expandableQuote(`${t(strings, 'agent.mcp.approve.details')}\n${args}`) : args] : []),
  ];
  return {
    question: blocks.join('\n\n'),
    choices: [t(strings, 'agent.mcp.approve.run'), t(strings, 'agent.mcp.approve.cancel')],
  };
}

export function buildAgentConfirm(
  getMainWin: GetWin,
  strings: Strings,
  origin: CommandOrigin,
  runId?: string,
): (req: AgentConfirmRequest) => Promise<boolean> {
  const ask: Ask = (request) => askRenderer(getMainWin(), request, runId);
  return async (req) => {
    switch (req.kind) {
      case 'flow':
        return confirmFlowWrite(req, ask, strings, origin);
      case 'shell':
        return confirmShell(req, ask, strings, origin);
      default:
        return confirmMcpWrite(req, ask, strings, origin);
    }
  };
}
