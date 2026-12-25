import { BOT_COMMAND_RE, BOT_OWN_COMMANDS } from './types';
import type { FlowDefinition, TriggerConfig } from './types';
import { missingRequiredVariables } from './flowVariables';
import { botTriggerAccess, isBotCommandClosed } from './botCommandAccess';
import type { McpCommandOwner } from './mcpCommand';
import { isUsableWatchFolder } from './flowFileTrigger';
import { isMessageSourcePlatform, messageTriggerAccount, messageTriggerChats } from './flowMessageTrigger';

export type FlowIssueKind =
  | 'commandMissing'
  | 'commandInvalid'
  | 'commandDuplicate'
  | 'commandReserved'
  | 'commandClosed'
  | 'missingRequiredVars'
  | 'commandShadowsConnector'
  | 'watchFolderUnset'
  | 'watchFolderMissing'
  | 'messageChatsUnset'
  | 'messageLinePcOff'
  | 'messageLineAccountOff';

export type FlowIssueScope = 'bot' | 'chat';

export interface FlowIssue {
  kind: FlowIssueKind;
  scope?: FlowIssueScope;
  command?: string;
  otherNames?: string[];
  wins?: boolean;
  varNames?: string[];
  folder?: string;
}

const KIND_RANK: Record<FlowIssueKind, number> = {
  commandDuplicate: 0,
  commandInvalid: 1,
  commandReserved: 1,
  commandMissing: 2,
  commandClosed: 3,
  watchFolderUnset: 4,
  watchFolderMissing: 5,
  messageChatsUnset: 6,
  messageLinePcOff: 7,
  messageLineAccountOff: 8,
  missingRequiredVars: 9,
  commandShadowsConnector: 10,
};

interface Claim {
  flowId: string;
  flowName: string;
}

export interface ConnectorCommandClash {
  command: string;
  owner: McpCommandOwner;
  server: { name: string };
}

export function triggerCommand(trigger: TriggerConfig): { scope: FlowIssueScope; command: string } | null {
  if (trigger.type !== 'bot' && trigger.type !== 'chat') return null;
  const raw = trigger.type === 'bot' ? trigger.botCommand : trigger.chatCommand;
  return { scope: trigger.type, command: (raw ?? '').toLowerCase().trim() };
}

function triggersOf(flow: FlowDefinition): TriggerConfig[] {
  return [flow.trigger, ...(flow.extraTriggers ?? [])];
}

function push(issues: Map<string, FlowIssue[]>, flowId: string, issue: FlowIssue): void {
  const list = issues.get(flowId);
  if (list) {
    list.push(issue);
    return;
  }
  issues.set(flowId, [issue]);
}

function pushShadowedConnectors(
  issues: Map<string, FlowIssue[]>,
  flows: FlowDefinition[],
  clashes: readonly ConnectorCommandClash[],
): void {
  const enabled = new Set(flows.filter((flow) => flow.enabled).map((flow) => flow.id));
  const lost = new Map<string, { flowId: string; command: string; names: string[] }>();
  for (const { command, owner, server } of clashes) {
    if (owner.kind !== 'flow' || !enabled.has(owner.flowId)) continue;
    const key = `${owner.flowId} ${command}`;
    const entry = lost.get(key) ?? { flowId: owner.flowId, command, names: [] };
    entry.names.push(server.name);
    lost.set(key, entry);
  }
  for (const { flowId, command, names } of lost.values()) {
    push(issues, flowId, { kind: 'commandShadowsConnector', scope: 'chat', command, otherNames: names });
  }
}

function pushWatchFolderIssues(
  issues: Map<string, FlowIssue[]>,
  flows: FlowDefinition[],
  watchMissing: ReadonlySet<string>,
): void {
  for (const flow of flows) {
    if (!flow.enabled) continue;
    const fileTriggers = triggersOf(flow).filter((trigger) => trigger.type === 'file');
    if (fileTriggers.length === 0) continue;
    if (fileTriggers.some((trigger) => !isUsableWatchFolder(trigger.watchFolder))) {
      push(issues, flow.id, { kind: 'watchFolderUnset' });
    } else if (watchMissing.has(flow.id)) {
      const folder = fileTriggers.map((trigger) => (trigger.watchFolder ?? '').trim()).join(', ');
      push(issues, flow.id, { kind: 'watchFolderMissing', folder });
    }
  }
}

function pushMessageTriggerIssues(
  issues: Map<string, FlowIssue[]>,
  flows: FlowDefinition[],
  linePcOff: boolean,
  lineAccountsOff: ReadonlySet<string>,
): void {
  for (const flow of flows) {
    if (!flow.enabled) continue;
    const messages = triggersOf(flow).filter((trigger) => trigger.type === 'message');
    if (messages.some((trigger) => !isMessageSourcePlatform(trigger.messagePlatform) || messageTriggerChats(trigger).length === 0)) {
      push(issues, flow.id, { kind: 'messageChatsUnset' });
    }
    const accounts = messages.filter((trigger) => trigger.messagePlatform === 'lineSelf').map(messageTriggerAccount);
    if (linePcOff && accounts.includes('')) push(issues, flow.id, { kind: 'messageLinePcOff' });
    if (accounts.some((account) => account !== '' && lineAccountsOff.has(account))) push(issues, flow.id, { kind: 'messageLineAccountOff' });
  }
}

export function collectFlowIssues(
  flows: FlowDefinition[],
  connectorClashes: readonly ConnectorCommandClash[] = [],
  watchMissing: readonly string[] = [],
  linePcOff = false,
  lineAccountsOff: readonly string[] = [],
): Map<string, FlowIssue[]> {
  const issues = new Map<string, FlowIssue[]>();
  const claims = new Map<string, Claim[]>();

  for (const flow of flows) {
    if (!flow.enabled) continue;
    for (const trigger of triggersOf(flow)) {
      const claim = triggerCommand(trigger);
      if (!claim) continue;
      const { scope, command } = claim;
      if (!command) {
        push(issues, flow.id, { kind: 'commandMissing', scope });
        continue;
      }
      if (!BOT_COMMAND_RE.test(command)) {
        push(issues, flow.id, { kind: 'commandInvalid', scope, command });
        continue;
      }
      if (scope === 'bot' && BOT_OWN_COMMANDS.includes(command)) {
        push(issues, flow.id, { kind: 'commandReserved', scope, command });
        continue;
      }
      if (trigger.type === 'bot' && isBotCommandClosed(botTriggerAccess(trigger))) {
        push(issues, flow.id, { kind: 'commandClosed', scope, command });
      }
      const key = `${scope} ${command}`;
      const claimants = claims.get(key) ?? [];
      if (claimants.some((c) => c.flowId === flow.id)) continue;
      claimants.push({ flowId: flow.id, flowName: flow.name });
      claims.set(key, claimants);
    }
  }

  for (const [key, claimants] of claims) {
    if (claimants.length < 2) continue;
    const [scope, command] = key.split(' ') as [FlowIssueScope, string];
    claimants.forEach((claim, index) => {
      push(issues, claim.flowId, {
        kind: 'commandDuplicate',
        scope,
        command,
        wins: index === 0,
        otherNames: claimants.filter((_, i) => i !== index).map((c) => c.flowName),
      });
    });
  }

  for (const flow of flows) {
    const missing = missingRequiredVariables(flow);
    if (missing.length === 0) continue;
    push(issues, flow.id, {
      kind: 'missingRequiredVars',
      varNames: missing.map((v) => v.label || v.key),
    });
  }

  pushShadowedConnectors(issues, flows, connectorClashes);
  pushWatchFolderIssues(issues, flows, new Set(watchMissing));
  pushMessageTriggerIssues(issues, flows, linePcOff, new Set(lineAccountsOff));

  for (const list of issues.values()) {
    list.sort((a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind]);
  }
  return issues;
}

export function hasAnyFlowIssue(issues: Map<string, FlowIssue[]>): boolean {
  return issues.size > 0;
}

export function isTriggerClosed(trigger: TriggerConfig): boolean {
  return trigger.type === 'bot' && isBotCommandClosed(botTriggerAccess(trigger));
}

const CONFLICT_KINDS: ReadonlySet<FlowIssueKind> = new Set(['commandDuplicate', 'commandReserved', 'commandShadowsConnector']);

export function findTriggerConflicts(issues: FlowIssue[], trigger: TriggerConfig): FlowIssue[] {
  const claim = triggerCommand(trigger);
  if (!claim?.command) return [];
  return issues.filter((issue) => CONFLICT_KINDS.has(issue.kind)
    && issue.scope === claim.scope
    && issue.command === claim.command);
}
