import { isDeepStrictEqual } from 'node:util';
import { IPC } from '../../shared/types';
import type { FlowDefinition } from '../../shared/types';
import type { KnowledgeFilePreview } from '../../shared/knowledgeStatus';
import { DEFAULT_SKILL_CONFIG } from '../../shared/flowSkillSpecs';
import { fileStepsOutsideSandbox, sensitiveTypesOf } from '../flow/agent/agentFlowShared';
import { onlyAtComputer, readsClipboard } from '../flow/agent/agentFlowRun';
import { getFlowVersion, restoredFlowFrom } from '../flow/flowVersions';
import { isInsideOutputDir } from '../outputPaths';
import type { ApiRate } from '../yobiApi/apiRate';
import { webGone, webReadable } from './webFiles';

export type GuardRefusal = 'here' | 'too_many' | 'file';

export type GuardVerdict =
  | { args: unknown[]; after?: (value: unknown) => unknown }
  | { refused: GuardRefusal };

export interface GuardDeps {
  flows: () => readonly FlowDefinition[];
  rate: ApiRate;
}

type Guard = (args: unknown[], keyId: string, deps: GuardDeps) => GuardVerdict | Promise<GuardVerdict>;

const HERE: GuardVerdict = { refused: 'here' };
const NO_FILE: GuardVerdict = { refused: 'file' };

async function readableOf(value: unknown): Promise<string[] | null> {
  if (!Array.isArray(value) || !value.every((file): file is string => typeof file === 'string')) return null;
  const readable = await Promise.all(value.map((file) => webReadable(file)));
  return readable.every(Boolean) ? value : null;
}

async function mayAddTo(conversation: unknown): Promise<boolean> {
  return conversation == null || conversation === ''
    || (typeof conversation === 'string' && conversation.endsWith('.md') && await isInsideOutputDir(conversation));
}

function asking(at: { conversation: number; files: number }): Guard {
  return async (args, keyId, { rate }) => {
    if (rate.take(keyId)) return { refused: 'too_many' };
    if (!await mayAddTo(args[at.conversation])) return NO_FILE;
    return args[at.files] == null || await readableOf(args[at.files]) ? { args } : NO_FILE;
  };
}

const stepsOf = (flow: FlowDefinition): { type: string; config: Record<string, string> }[] =>
  flow.steps.map(({ label: _label, color: _color, ...step }) => ({ ...step, type: String(step.type), config: { ...(DEFAULT_SKILL_CONFIG[step.type] ?? {}), ...step.config } }));

export async function heldFileFlow(flow: FlowDefinition): Promise<boolean> {
  return !flow.enabled && await fileStepsOutsideSandbox(stepsOf(flow));
}

const actsOnComputer = (flow: FlowDefinition): boolean => sensitiveTypesOf(flow.steps.map((step) => String(step.type))).length > 0;

export async function switchedOnHereOnly(flow: FlowDefinition): Promise<boolean> {
  return !flow.enabled && (actsOnComputer(flow) || await heldFileFlow(flow));
}

const workOf = (flow: FlowDefinition): unknown => JSON.parse(JSON.stringify([stepsOf(flow), flow.trigger, flow.extraTriggers ?? [], flow.variables ?? []]));

async function savingFlow(args: unknown[], { flows }: GuardDeps): Promise<GuardVerdict> {
  const next = args[0] as FlowDefinition | undefined;
  if (!next || typeof next !== 'object' || !Array.isArray(next.steps) || !next.trigger) return HERE;
  const stored = flows().find(({ id }) => id === next.id);
  const same = stored !== undefined && isDeepStrictEqual(workOf(stored), workOf(next));
  if (actsOnComputer(next)) return same && (stored.enabled || !next.enabled) ? { args } : HERE;
  if (same) return next.enabled && await heldFileFlow(stored) ? HERE : { args };
  if (readsClipboard(next) && !(stored && readsClipboard(stored))) return HERE;
  return await fileStepsOutsideSandbox(stepsOf(next)) ? HERE : { args };
}

export async function versionReachesOut(stored: FlowDefinition, restored: FlowDefinition): Promise<boolean> {
  return restored.enabled && await fileStepsOutsideSandbox(stepsOf(restored)) && !await fileStepsOutsideSandbox(stepsOf(stored));
}

async function versionGoingBack(args: unknown[], { flows }: GuardDeps): Promise<GuardVerdict> {
  const [flowId, vid] = args;
  const stored = flows().find(({ id }) => id === flowId);
  const version = stored && typeof vid === 'string' ? await getFlowVersion(stored.id, vid) : null;
  if (!stored || !version) return { args };
  return await versionReachesOut(stored, restoredFlowFrom(stored, version.flow).flow) ? HERE : { args };
}

export async function browserRuns(id: unknown, flows: readonly FlowDefinition[]): Promise<boolean> {
  const flow = flows.find((one) => one.id === id);
  return !flow || (!onlyAtComputer(flow) && !await heldFileFlow(flow));
}

function withoutCodes(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(withoutCodes);
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, key === 'pendingCodes' ? [] : withoutCodes(inner)]));
}

const hidingCodes: Guard = (args) => ({ args, after: withoutCodes });

export const WEB_PREVIEW_PDF_MAX = 25 * 1024 * 1024;

function pdfAsText(value: unknown): unknown {
  const preview = value as KnowledgeFilePreview | null;
  if (preview?.kind !== 'pdf' || !('data' in preview)) return value;
  const { data } = preview;
  if (data.byteLength > WEB_PREVIEW_PDF_MAX) return { kind: 'tooLarge' } satisfies KnowledgeFilePreview;
  return { kind: 'pdf', base64: Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('base64') } satisfies KnowledgeFilePreview;
}

const GUARDS: Readonly<Record<string, Guard>> = {
  [IPC.AGENT_RUN]: asking({ conversation: 3, files: 4 }),
  [IPC.AGENT_RESUME]: async (args, keyId, { rate }) => {
    if (args[1] === undefined && rate.take(keyId)) return { refused: 'too_many' };
    return args[3] == null || await readableOf(args[3]) ? { args } : NO_FILE;
  },
  [IPC.FLOW_RUN_CHAT_COMMAND]: async (args, keyId, deps) => (await browserRuns(args[0], deps.flows()) ? asking({ conversation: 3, files: 6 })(args, keyId, deps) : HERE),
  [IPC.TRIGGER_PROMPT_WITH_OPTIONS]: async (args, keyId, { rate }) => {
    if (rate.take(keyId)) return { refused: 'too_many' };
    const options = args[0] && typeof args[0] === 'object' ? args[0] as Record<string, unknown> : {};
    if (!await mayAddTo(options.conversationPath)) return NO_FILE;
    return options.attachments == null || await readableOf(options.attachments) ? { args: [options] } : NO_FILE;
  },
  [IPC.ATTACHMENTS_LEFT]: async ([paths]) => {
    if (!Array.isArray(paths) || !paths.every((file) => typeof file === 'string')) return NO_FILE;
    const gone = await Promise.all(paths.map((file: string) => webGone(file)));
    const left = await readableOf(paths.filter((_file, index) => !gone[index]));
    return left ? { args: [left] } : NO_FILE;
  },
  [IPC.IMPORT_CONVERSATIONS]: async (args) => (await readableOf(args[0]) ? { args: [args[0]] } : NO_FILE),
  [IPC.KB_IMPORT]: async (args) => (await readableOf(args[1]) ? { args: [args[0], args[1]] } : NO_FILE),
  [IPC.KB_FILE_PREVIEW]: (args) => ({ args, after: pdfAsText }),
  [IPC.FLOW_SAVE]: (args, _keyId, deps) => savingFlow(args, deps),
  [IPC.FLOW_EXECUTE]: async (args, _keyId, deps) => (await browserRuns(args[0], deps.flows()) ? { args } : HERE),
  [IPC.FLOW_VERSION_RESTORE]: (args, _keyId, deps) => versionGoingBack(args, deps),
  [IPC.FLOW_SET_ENABLED_MANY]: async ([ids, enabled], _keyId, { flows }) => {
    if (!Array.isArray(ids) || typeof enabled !== 'boolean') return HERE;
    if (enabled) for (const flow of flows()) if (ids.includes(flow.id) && await switchedOnHereOnly(flow)) return HERE;
    return { args: [ids, enabled] };
  },
  [IPC.AGENT_ACCESS]: (args) => ((args[0] as { action?: unknown } | undefined)?.action === 'get' ? { args: [{ action: 'get' }] } : HERE),
  [IPC.CAPTURE_MARKDOWN_IMAGE]: (args) => {
    const request = args[0] as { options?: object } | undefined;
    return { args: [{ ...request, options: { ...request?.options, mode: 'save' } }] };
  },
  [IPC.GET_TELEGRAM_SETTINGS]: hidingCodes,
  [IPC.GET_LINE_SETTINGS]: hidingCodes,
  [IPC.SOCKET_BOT_GET_SETTINGS]: hidingCodes,
};

export const GUARDED_CHANNELS: readonly string[] = Object.keys(GUARDS);

export function guardCall(channel: string, args: unknown[], keyId: string, deps: GuardDeps): GuardVerdict | Promise<GuardVerdict> {
  return GUARDS[channel]?.(args, keyId, deps) ?? HERE;
}
