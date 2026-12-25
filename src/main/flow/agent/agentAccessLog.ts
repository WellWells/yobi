import { AsyncLocalStorage } from 'node:async_hooks';
import * as os from 'node:os';
import * as path from 'node:path';
import { limitsAgentFiles } from '../../../shared/agentAccess';
import type { AccessReason } from '../../../shared/agentAccess';
import { maskSecrets } from '../../../shared/secretMask';
import { sendLog } from '../../helpers';
import type { AgentToolScope } from './agentTools';
import { agentAccess, permitsTool } from './agentAccess';
import { wentRedirected, wentUnanswered } from './confirmUnanswered';

type Action = 'read' | 'write' | 'list' | 'knowledge' | 'attachment' | 'filter' | 'shell' | 'clipboard'
  | 'sysinfo' | 'ai_usage' | 'flow' | 'connector' | 'address';
type Reason = AccessReason | 'tool_off' | 'file_scope' | 'declined' | 'unanswered' | 'redirected'
  | 'invalid_path' | 'pending' | 'too_long' | 'invalid_skill' | 'connector_only' | 'gate' | 'precheck'
  | 'too_large' | 'folder' | 'not_regular' | 'elevated' | 'command_text' | 'command_wait'
  | 'invalid_arguments' | 'unavailable' | 'unapproved' | 'untrusted_address' | 'restricted';
type Via = 'policy' | 'confirmed' | 'always_allow' | 'chat' | 'discovery' | 'lookup' | 'alias' | 'confirmation';
interface Details {
  target?: string;
  via?: Via;
  connector?: string;
  operation?: string;
  count?: number;
  tool?: string;
  step?: number;
}
interface Call {
  tool: string;
  step: number;
  checked: boolean;
  pendingStep?: number;
}
const calls = new AsyncLocalStorage<Call>();

export function configForLog(tool: string, config: Record<string, string>): string {
  if (tool === 'shell' || tool === 'file_write' || tool === 'file_read' || tool === 'file_list') return '[details omitted]';
  if (tool === 'clipboard') return config.action === 'write' ? 'write' : 'read';
  return maskSecrets(JSON.stringify(config), false);
}

function safe(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const home = os.homedir();
  const prefix = value.slice(0, home.length);
  const atHome = path.isAbsolute(value) && path.relative(home, prefix) === ''
    && (value.length === home.length || /[\\/]/.test(value[home.length]));
  const text = atHome ? `~${value.slice(home.length)}` : value;
  return maskSecrets(text, false).replace(/[\u0085\u2028\u2029]/g, ' ').slice(0, 2_048);
}

function emit(fields: object): void {
  const call = calls.getStore();
  const context = call && { step: call.step, pendingStep: call.pendingStep, tool: safe(call.tool) };
  sendLog(`[Agent] [permission] ${JSON.stringify({ ...context, ...fields })}`);
}

function verdict(reason: Reason): string {
  switch (reason) {
    case 'allowed': return 'allow';
    case 'pending': return 'pending';
    case 'unavailable': case 'invalid_arguments': case 'invalid_path': case 'invalid_skill':
    case 'redirected': case 'unanswered': case 'unapproved': return 'not_run';
    default: return 'deny';
  }
}

export function logAccess(action: Action, reason: Reason, details: Details = {}): void {
  const call = calls.getStore();
  if (call) call.checked = true;
  emit({
    phase: action === 'filter' || details.via === 'discovery' ? 'filter' : 'decision',
    action, decision: verdict(reason),
    ...(details.step !== undefined ? { step: details.step } : {}),
    reason, via: details.via ?? 'policy',
    ...(details.tool ? { tool: safe(details.tool) } : {}),
    target: safe(details.target), connector: safe(details.connector),
    operation: safe(details.operation), count: details.count,
  });
}

export function withPermissionCall<T extends { status: string; deferred?: unknown }>(
  tool: string, step: number, execute: () => Promise<T>, pendingStep?: number,
): Promise<T> {
  const call: Call = { tool, step, checked: false, pendingStep };
  return calls.run(call, async () => {
    let status = 'interrupted';
    try {
      const result = await execute();
      status = result.deferred ? 'pending' : result.status;
      return result;
    } finally {
      if (call.checked) emit({ phase: 'result', status });
    }
  });
}

export function logPolicy(origin: string, readAnywhere: boolean): void {
  const access = agentAccess();
  emit({
    phase: 'settings', origin, readAnywhere, mode: access.mode,
    allowedFolders: access.allowed.length, blockedFolders: access.blocked.length,
    shell: access.shell, clipboard: access.clipboard, sysinfo: access.sysinfo,
  });
}

export function withoutPermissionCall<T>(run: () => T): T {
  return calls.exit(run);
}

export function logToolScope(scope: AgentToolScope, flows: boolean, readAnywhere: boolean): void {
  const skills = scope.skills;
  emit({
    phase: 'scope', read: skills.includes('file_read'), write: skills.includes('file_write'),
    list: skills.includes('file_list'), readAnywhere: readAnywhere && skills.includes('file_read'),
    shell: skills.includes('shell'), clipboard: skills.includes('clipboard'), sysinfo: skills.includes('sysinfo'),
    flows, libraries: scope.knowledge?.length ?? 0,
  });
}

export function disabledReason(tool = 'flow'): 'file_scope' | 'tool_off' {
  const access = agentAccess();
  const off = !access.shell || (tool !== 'shell' && !access.sysinfo) || (tool === 'flow' && !access.clipboard);
  return !off && limitsAgentFiles(access) ? 'file_scope' : 'tool_off';
}

type Answer = 'always_allow' | 'chat' | 'account' | 'too_long' | 'unapproved';
const answers = new WeakMap<object, Answer>();

export function markAnswer(request: object, source: Answer): void {
  answers.set(request, source);
}

export function approvalVia(request: object): Via {
  const source = answers.get(request);
  return source === 'always_allow' || source === 'chat' ? source : 'confirmed';
}

export function refusal(request: object): Reason {
  const source = answers.get(request);
  if (source === 'account' || source === 'too_long' || source === 'unapproved') return source;
  return wentRedirected(request) ? 'redirected' : wentUnanswered(request) ? 'unanswered' : 'declined';
}

export function checkFlowSave(tool: 'build_flow' | 'edit_flow', request?: object, approved = false): boolean {
  const allowed = approved && permitsTool(tool);
  const reason = approved ? (allowed ? 'allowed' : disabledReason()) : request ? refusal(request) : 'unapproved';
  logAccess('flow', reason, { operation: 'save', via: approved ? 'confirmed' : 'confirmation' });
  return allowed;
}

export function checkToolAccess(tool: string, clipboardAction?: string): boolean {
  const allowed = permitsTool(tool);
  switch (tool) {
    case 'shell':
      if (!allowed) logAccess('shell', disabledReason('shell'));
      break;
    case 'sysinfo': case 'clipboard':
      logAccess(tool, allowed ? 'allowed' : 'tool_off',
        tool === 'clipboard' ? { operation: clipboardAction === 'write' ? 'write' : 'read' } : {});
      break;
    case 'ai_usage':
      logAccess(tool, allowed ? 'allowed' : disabledReason(tool));
      break;
    case 'build_flow': case 'edit_flow': case 'assess_flow': case 'run_flow':
      logAccess('flow', allowed ? 'allowed' : disabledReason());
      break;
  }
  return allowed;
}
