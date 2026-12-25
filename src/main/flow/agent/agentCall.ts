import { permitsTool } from './agentAccess';
import { approvalVia, checkToolAccess, disabledReason, logAccess, refusal, withPermissionCall } from './agentAccessLog';
import * as path from 'node:path';
import type { AgentTraceEvent, SkillType } from '../../../shared/types';
import { isRecordingFile } from '../../../shared/attachmentFormats';
import { BUILTIN_TRANSLATE_SERVER_ID } from '../../../shared/builtinConnectors';
import type { ResearchProgress } from '../../../shared/researchProgress';
import type { FlowExecutorDeps } from '../types';
import { executeSkill, execTrustedCalls } from '../skills';
import { commandRan } from '../skills/shellProcess';
import { unwrapStepOutput } from '../executor';
import { agentResultRules } from './agentResultRules';
import { FlowAbortError, resolveStepTimeoutMs, withStepTimeout } from '../runtime';
import { sendLog } from '../../helpers';
import { SearchBlockedError } from '../../search/blocked';
import { SignInPageError } from '../../net/signInPage';
import { REDIRECTED_CHANGE, UNANSWERED_CHANGE, wentRedirected, wentUnanswered } from './confirmUnanswered';
import type { SearchAsker } from '../../search/types';
import type { McpRegistry } from '../../mcp';
import type { McpCallAccess } from '../../mcp/mcpTypes';
import { officeViaConnector, shellRunsOfficecli } from '../../office/officeCommand';
import { WORKSPACE_FOLDER, agentReadPathFor, denyReasonForFileTool, resolveAgentReadPath, withAgentReadPath, withAgentWritePath } from './agentSandbox';
import { fileReadRefusal } from './readScope';
import { sensitiveCommandReason } from './sensitivePaths';
import { isElevated } from './elevation';
import { maskSecrets } from './secretMask';
import { isBuiltinTool, runBuiltinTool } from './agentBuiltins';
import { isAiUsageStatusCommand, runAiUsage } from './agentAiUsage';
import { runUseSkill, skillDirForShell } from './agentSkillTool';
import { PRICE_SKILL } from './agentPrice';
import type { AgentBuiltinTool, BuiltinDeps, FlowSaveRequest, FlowWriteConfirmRequest } from './agentBuiltins';
import { FILES_NOT_DELIVERED, executeMcpProposal } from './mcpAction';
import { NO_POST_MEDIA, planAgentDownload, subtitlesNext } from './agentDownload';
import type { McpConfirmRequest } from './mcpAction';
import { findMcpServer } from './mcpTools';
import type { McpAction, McpRuntimeIndex } from './mcpTools';
import type { ToolCaller } from './toolContracts';
import { refusedAddressObservation } from './addressRule';
import type { AddressRule, RuledCall } from './addressRule';
import { isPassingFailure } from './passingFailure';
import { CONFIRM_REQUIRED_TOOLS, SUBAGENT_EXCLUDED_SKILLS } from './agentTools';
import type { AgentAction } from './agentTools';
import type { EvidenceLedger } from './evidenceLedger';
import type { GoalIntent } from './actionGate';
import { chatQuestionRefusal, shellLengthDenyReason, shellTextDenyReason, shellWaitDenyReason } from './shellApproval';
import type { ShellApprovalText } from './shellApproval';
import { isTrustedBy, plainCommandFacts, shellTrustFor, splitPlainCommandFor } from './shellTrust';
import type { PlainCommandFacts, ShellTrust, TrustContext, TrustKey } from './shellTrust';
import { trustedCommandLabel } from '../../../shared/trustedCommands';
import { sourcesLine } from './agentCitations';
import type { CitationPool, ResearchSource } from './agentCitations';

export interface ShellConfirmRequest {
  kind: 'shell';
  command: string;
  interpreter: string;
  cwd: string;
  skill?: string;
  summary?: string;
  facts?: PlainCommandFacts;
  trust?: TrustKey[];
  oneTimeAction?: string;
}

export type AgentConfirmRequest = McpConfirmRequest | FlowWriteConfirmRequest | ShellConfirmRequest;


export const WRITE_TOOLS = new Set<SkillType>(['shell', 'file_write', 'youtube_download']);

function builtinEffect(tool: string, status: 'ok' | 'error'): { landed?: true; touched?: true } {
  if (tool === 'run_flow') return { touched: true };
  if (status !== 'ok') return {};
  if (tool === 'build_flow' || tool === 'edit_flow') return { landed: true };
  return tool === 'export_file' || tool === 'draw_image' ? { touched: true } : {};
}

function asksAModel(tool: SkillType, config: Record<string, string>): boolean {
  return tool === 'llm' || tool === 'research' || (tool === 'file_read' && isRecordingFile(config.path));
}

export const COMMAND_RAN_NOTE = 'The command did run before it failed, so part of what it does may already be done. Look at the current state before running anything that repeats it, and never say that nothing was changed.';

const COMMAND_ERROR_HEAD = 4_000;
const COMMAND_ERROR_TAIL = 8_000;

function clipCommandError(text: string): string {
  const cut = text.length - COMMAND_ERROR_HEAD - COMMAND_ERROR_TAIL;
  return cut <= 0 ? text : `${text.slice(0, COMMAND_ERROR_HEAD)}\n…[${cut} chars left out]\n${text.slice(-COMMAND_ERROR_TAIL)}`;
}

const LOCAL_SOURCE_TOOLS = new Set<SkillType>(['file_read', 'clipboard', 'sysinfo', 'shell']);

const AGENT_STEP_ID = 'agent';

const READ_TOOLS = new Set<SkillType>(['file_read', 'file_list']);

export const FILE_NOT_FOUND_HINT = `NOT FOUND. Documents/, Downloads/ and Desktop/ are the user's own folders; any other relative path is inside ${WORKSPACE_FOLDER}. Use file_list on the folder to get the exact name. If the file still cannot be found, tell the user it was not found — never answer from a different document in its place.`;

export function notFoundHint(tool: SkillType, err: unknown): string {
  if (!READ_TOOLS.has(tool)) return '';
  const code = (err as { code?: unknown } | null)?.code;
  const message = err instanceof Error ? err.message : String(err);
  const missing = code === 'ENOENT' || code === 'ENOTDIR' || /\bENOENT\b/.test(message);
  return missing ? `\n${FILE_NOT_FOUND_HINT}` : '';
}

async function shellDenyReason(config: Record<string, string>): Promise<string | null> {
  const textReason = shellTextDenyReason(config, process.platform);
  if (textReason) {
    logAccess('shell', 'command_text');
    return textReason;
  }
  const waitReason = shellWaitDenyReason(config.command ?? '');
  if (waitReason) {
    logAccess('shell', 'command_wait');
    return waitReason;
  }
  const lengthReason = shellLengthDenyReason(config.command ?? '');
  if (lengthReason) {
    logAccess('shell', 'too_long');
    return lengthReason;
  }
  if (await isElevated()) {
    logAccess('shell', 'elevated');
    return 'refused: this app is running with administrator rights, and a command started from here would inherit them. The agent will not run shell commands as administrator. Do not retry it — tell the user to restart the app normally if they want you to run commands.';
  }
  const sensitive = sensitiveCommandReason(config.command ?? '');
  if (sensitive) logAccess('shell', 'protected');
  return sensitive;
}

function grantFacts(trust: ShellTrust | null): Pick<ShellConfirmRequest, 'trust' | 'oneTimeAction'> {
  if (trust?.oneTimeAction) return { oneTimeAction: trust.oneTimeAction };
  return trust?.keys.length ? { trust: trust.keys } : {};
}

export function shellTrustContext(ctx: Pick<CallContext, 'workspaceDir' | 'fileRoots'>): TrustContext {
  return { cwd: ctx.workspaceDir, readRoots: ctx.fileRoots, writeRoots: [ctx.workspaceDir] };
}

export function shellInterpreter(config: Record<string, string>): string {
  if (process.platform === 'win32') {
    return (config.shell ?? 'cmd').toLowerCase() === 'powershell' ? 'powershell.exe' : 'cmd.exe';
  }
  const selected = (config.shell ?? '').trim();
  if (selected && selected !== 'auto') return selected;
  return process.env.SHELL ?? (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash');
}

function holdCharts(deps: FlowExecutorDeps): { deps: FlowExecutorDeps; keep: () => void } {
  const { onStockChart, onWeatherChart, onWidget } = deps;
  const held: (() => void)[] = [];
  return {
    deps: {
      ...deps,
      ...(onStockChart ? { onStockChart: (chart) => { held.push(() => onStockChart(chart)); } } : {}),
      ...(onWeatherChart ? { onWeatherChart: (chart) => { held.push(() => onWeatherChart(chart)); } } : {}),
      ...(onWidget ? { onWidget: (widget) => { held.push(() => onWidget(widget)); } } : {}),
    },
    keep: () => held.forEach((add) => add()),
  };
}

export async function runTool(
  tool: SkillType,
  config: Record<string, string>,
  deps: FlowExecutorDeps,
  budgetRemainingMs: number,
  signal?: AbortSignal,
  trust?: ShellTrust,
): Promise<string> {
  const timeoutMs = Math.max(10_000, Math.min(resolveStepTimeoutMs(tool, deps, config), budgetRemainingMs));
  if (tool === 'shell' && trust) {
    return execTrustedCalls(trust.calls, {
      command: config.command ?? '',
      cwd: config.cwd ?? '',
      ...(config.skillDir ? { skillDir: config.skillDir } : {}),
      timeoutMs,
      ...(signal ? { signal } : {}),
    });
  }
  if (tool === 'llm' || tool === 'shell') {
    return executeSkill(tool, AGENT_STEP_ID, config, deps, timeoutMs, signal);
  }
  const own = new AbortController();
  const stop = (): void => own.abort();
  if (signal?.aborted) stop();
  signal?.addEventListener('abort', stop, { once: true });
  const charts = holdCharts(deps);
  try {
    const output = await withStepTimeout(executeSkill(tool, AGENT_STEP_ID, config, charts.deps, timeoutMs, own.signal), timeoutMs, tool, stop, signal);
    charts.keep();
    return output;
  } finally {
    signal?.removeEventListener('abort', stop);
  }
}

function buildObservation(output: string, subVars: Record<string, string>): string {
  const extras = Object.entries(subVars)
    .filter(([key, value]) => value && value !== output && key !== 'isFailed' && key !== 'transcript')
    .map(([key, value]) => `${key}=${value.length > 200 ? `${value.slice(0, 200)}…` : value}`);
  return extras.length > 0 ? `${output}\n[fields] ${extras.join('; ')}` : output;
}

export interface CallContext {
  deps: FlowExecutorDeps;
  mcpIndex: McpRuntimeIndex;
  mcpRegistry: McpRegistry | null;
  ledger: EvidenceLedger;
  runId: string;
  intent: () => GoalIntent | null;
  askAnswers: readonly string[];
  askPickedFirst?: boolean;
  gate: { blocked: number; autoContext: number };
  unattended: boolean;
  caller: ToolCaller;
  askUser: (request: AgentConfirmRequest) => Promise<boolean>;
  deferShell?: (request: ShellConfirmRequest) => ShellApprovalText;
  trustedShell?: () => readonly TrustKey[];
  deferChanges?: boolean | readonly string[];
  approvedStandsFor?: string;
  builtins: BuiltinDeps;
  fileRoots: string[];
  readAnywhere?: boolean;
  workspaceDir: string;
  remainingMs: () => number;
  keepPictures?: (files: readonly string[]) => Promise<void>;
  keepDisplayText?: (text: string, result?: string) => void;
  keepVideoList?: (link: string) => void;
  keepDocuments?: (files: readonly string[]) => Promise<void>;
  deliversFiles?: boolean;
  callAccess?: () => McpCallAccess;
  saveActions?: () => Promise<void>;
  officeServer?: string;
  onTrace?: (event: AgentTraceEvent) => void;
  signal?: AbortSignal;
  addresses?: AddressRule;
  citations?: CitationPool;
  asker?: SearchAsker;
}

export interface CallOutcome {
  observation: string;
  status: 'ok' | 'error';
  write: boolean;
  landed: boolean;
  transientBlock: boolean;
  unsure?: true;
  touched?: true;
  passing?: true;
  unsent?: true;
  handedOver?: string;
  ran?: Record<string, string>;
  research?: ResearchProgress;
  deferred?: ShellConfirmRequest | McpConfirmRequest | FlowSaveRequest;
  answer?: string;
  partial?: boolean;
  foreign?: boolean;
  unsourced?: boolean;
}

export const RESEARCH_UNSOURCED_NOTE =
  'none: no page read answers this. Search differently or try another tool; failing that, deliver or finish saying it was not found and what was searched.';

function parseResearchSources(raw: string | undefined): ResearchSource[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(parsed)
      ? parsed.filter((item): item is ResearchSource => typeof item?.title === 'string' && typeof item?.link === 'string')
      : [];
  } catch {
    return [];
  }
}

function researchOutcome(output: string, subVars: Record<string, string>, pool: CitationPool): CallOutcome {
  const { sources, ...fields } = subVars;
  const { text, cited } = pool.absorb(output, parseResearchSources(sources));
  const line = sourcesLine(cited);
  const unsourced = cited.length === 0;
  const shown = unsourced ? { ...fields, citations: RESEARCH_UNSOURCED_NOTE } : fields;
  const observation = maskSecrets(buildObservation(line ? `${text}\n${line}` : text, shown), false);
  return {
    ...outcome(observation, 'ok'),
    answer: maskSecrets(text, false),
    partial: Boolean(fields.note),
    ...(fields.languageNote ? { foreign: true } : {}),
    ...(unsourced ? { unsourced: true } : {}),
  };
}

const PRICE_GUIDE_HEADING = `HOW TO READ AND PRESENT THESE PRICES (the "${PRICE_SKILL}" skill, loaded now; follow it, above all its OUTPUT RULES: the offers without links, in the form for this answer's surface, then links under them for the lowest and the recommended offer only):`;

const mistypedNames = new WeakMap<BuiltinDeps, string>();

function withMistypedReminder(observation: string, query: string, run: BuiltinDeps): string {
  const corrected = /^\{"typed":"((?:[^"\\]|\\.)+)","query":"((?:[^"\\]|\\.)+)"/.exec(observation);
  if (corrected) {
    mistypedNames.set(run, corrected[1]);
    return `MISTYPED NAME: the user typed "${corrected[1]}"; the shops spell it "${corrected[2]}", and these are the results for "${corrected[2]}". The answer must say so in one line right after the verdict (the name as typed, the name searched, and that typing the exact name finds more shops and more precise prices), and must write the product's name as the titles do.\n\n${observation}`;
  }
  const typed = mistypedNames.get(run);
  if (!typed || typed === query) return observation;
  return `${observation}\n\nREMINDER: the user typed "${typed}", which the shops read as a misspelling of the name searched here. The answer must say so in one line right after the verdict: the name as typed, the name searched for, and that typing the exact name finds more shops and more precise prices.`;
}

function outcome(observation: string, status: 'ok' | 'error', write = false, landed = false): CallOutcome {
  return { observation, status, write, landed, transientBlock: false };
}

export async function savedFilesObservation(files: readonly string[], keep: ((files: readonly string[]) => Promise<void>) | undefined, extra = '', delivered = true): Promise<string> {
  await keep?.(files).catch(() => undefined);
  const names = await Promise.all(files.map(async (file) => (await agentReadPathFor(file)) ?? path.basename(file)));
  const shown = names.map((name) => `"${name}"`);
  const them = shown.length === 1 ? 'it' : 'them';
  const delivery = delivered ? `${shown.length === 1 ? 'It goes' : 'They go'} out with your answer by itself.` : FILES_NOT_DELIVERED;
  const where = names.some((name) => /^(?:~\/|[A-Za-z]:\/|\/)/.test(name)) ? '' : ` in ${WORKSPACE_FOLDER}`;
  return `Saved ${shown.join(', ')}${where}; other tools take ${them} by that path. ${delivery}${extra}`;
}

export async function runCall(
  ctx: CallContext,
  action: AgentAction | McpAction,
  recordConfig: Record<string, string>,
  step: number,
  signature: string,
  pendingStep?: number,
): Promise<CallOutcome> {
  const name = action.action === 'call_mcp' ? `mcp:${action.name}` : action.tool ?? '';
  return withPermissionCall(name, step, () => dispatchCall(ctx, action, recordConfig, step, signature, name), pendingStep);
}

async function dispatchCall(
  ctx: CallContext, action: AgentAction | McpAction, recordConfig: Record<string, string>,
  step: number, signature: string, name: string,
): Promise<CallOutcome> {
  const ruled: RuledCall = {
    tool: name,
    config: recordConfig,
    ...(action.action === 'call_mcp' ? { server: findMcpServer(ctx.mcpIndex, action.server) ?? null } : {}),
  };
  const address = ctx.addresses?.refused(ruled);
  if (address) {
    logAccess('address', 'untrusted_address');
    sendLog(`🔒 [Agent] ${name}: not opened — an address the run was never given, after reading private data`);
    const observation = refusedAddressObservation(address);
    ctx.addresses?.settled(ruled, observation);
    return { ...outcome(observation, 'error'), transientBlock: true };
  }
  try {
    const result = await runCallUnguarded(ctx, action, recordConfig, step, signature);
    if (!result.deferred) ctx.addresses?.settled(result.ran ? { ...ruled, config: result.ran } : ruled, result.observation);
    return result;
  } catch (err) {
    if (err instanceof FlowAbortError) throw err;
    const message = err instanceof Error ? err.message : String(err);
    sendLog(`⚠️ [Agent] ${name} threw: ${maskSecrets(message, true)}`);
    const isWrite = action.action !== 'call_mcp' && WRITE_TOOLS.has((action.tool ?? '') as SkillType);
    return outcome(`ERROR: ${name} failed: ${maskSecrets(message, false)}`, 'error', isWrite);
  }
}

async function runCallUnguarded(
  ctx: CallContext,
  action: AgentAction | McpAction,
  recordConfig: Record<string, string>,
  step: number,
  signature: string,
): Promise<CallOutcome> {
  const stage = (label: Parameters<NonNullable<BuiltinDeps['onStage']>>[0], detail?: string): void =>
    ctx.onTrace?.({ kind: 'stage', turn: step, label, ...(detail ? { detail } : {}) });

  if (action.action === 'call_mcp') {
    const result = await executeMcpProposal({
      index: ctx.mcpIndex,
      registry: ctx.mcpRegistry!,
      ledger: ctx.ledger,
      runId: ctx.runId,
      intent: ctx.intent(),
      answers: ctx.askAnswers,
      ...(ctx.askPickedFirst ? { latestPickedFirst: true } : {}),
      gate: ctx.gate,
      unattended: ctx.unattended,
      caller: ctx.caller,
      confirm: (request: McpConfirmRequest) => ctx.askUser(request),
      ...(ctx.deferChanges ? { deferChanges: ctx.deferChanges } : {}),
      ...(ctx.approvedStandsFor ? { approvedStandsFor: ctx.approvedStandsFor } : {}),
      onStage: (label) => stage(label),
      ...(ctx.keepPictures ? { keepPictures: ctx.keepPictures } : {}),
      ...(ctx.keepDisplayText ? { keepDisplayText: ctx.keepDisplayText } : {}),
      ...(ctx.keepVideoList ? { keepVideoList: ctx.keepVideoList } : {}),
      ...(ctx.deps.onWidget ? { keepWidget: ctx.deps.onWidget } : {}),
      ...(ctx.deps.drawsWidgets ? { drawsWidgets: true } : {}),
      ...(ctx.keepDocuments ? { keepDocuments: ctx.keepDocuments } : {}),
      ...(ctx.callAccess ? { callAccess: ctx.callAccess } : {}),
      ...(ctx.saveActions ? { saveActions: ctx.saveActions } : {}),
      ...(ctx.deliversFiles === false ? { deliversFiles: false } : {}),
      log: sendLog,
      ...(ctx.signal ? { signal: ctx.signal } : {}),
    }, action, step, signature);
    if (result.deferred) return { ...outcome('', 'ok'), deferred: result.deferred };
    if (result.status === 'error') sendLog(`⚠️ [Agent] mcp:${action.name}: ${result.observation.slice(0, 160)}`);
    return {
      observation: result.observation,
      status: result.status,
      write: result.write,
      landed: result.write && result.landed,
      transientBlock: result.transientBlock,
      ...(result.unsure ? { unsure: true as const } : {}),
      ...(result.ran ? { ran: { ...recordConfig, arguments: JSON.stringify(result.ran) } } : {}),
      ...(result.touched ? { touched: true } : {}),
      ...(result.passing ? { passing: true as const } : {}),
      ...(result.write && !result.record?.outcome ? { unsent: true as const } : {}),
      ...(result.handedOver ? { handedOver: result.handedOver } : {}),
    };
  }

  const toolName = action.tool ?? '';
  if (!checkToolAccess(toolName, recordConfig.action)) {
    return outcome('ERROR: This tool is disabled in Agent permissions. Do not retry or use another tool to bypass it.', 'error', WRITE_TOOLS.has(toolName as SkillType));
  }
  if (toolName === 'shell' && ctx.officeServer && shellRunsOfficecli(recordConfig.command)) {
    logAccess('shell', 'connector_only');
    sendLog('↪️ [Agent] shell officecli refused — the office connector runs it');
    return outcome(`ERROR: ${officeViaConnector(ctx.officeServer)}`, 'error');
  }
  if (toolName === 'shell' && ctx.builtins.skills?.namedTools?.ai_usage && isAiUsageStatusCommand(recordConfig)) {
    logAccess('ai_usage', 'allowed', { via: 'alias' });
    const result = await runAiUsage({}, ctx.builtins);
    sendLog('🔎 [Agent] fixed AI status query: using the background usage operation');
    return outcome(result.observation, result.status);
  }
  if (isBuiltinTool(toolName)) {
    const result = await runBuiltinTool(toolName as AgentBuiltinTool, recordConfig, ctx.builtins, step);
    if (result.deferred) {
      logAccess('flow', 'pending', { via: 'chat', operation: 'save' });
      return { ...outcome('', 'ok'), deferred: result.deferred };
    }
    if (result.status === 'error') sendLog(`⚠️ [Agent] ${toolName}: ${result.observation.slice(0, 160)}`);
    if (result.sources?.length && ctx.citations) {
      for (const source of result.sources) ctx.addresses?.seen(source.link);
      const { text, cited } = ctx.citations.absorb(result.observation, result.sources);
      return outcome([text, sourcesLine(cited)].filter(Boolean).join('\n'), result.status);
    }
    const skills = ctx.builtins.skills;
    const priced = toolName === 'price_search' && result.status === 'ok';
    const observation = priced ? withMistypedReminder(result.observation, recordConfig.query ?? '', ctx.builtins) : result.observation;
    if (priced && skills && skills.entries.some((entry) => entry.name === PRICE_SKILL) && !skills.loaded.includes(PRICE_SKILL)) {
      const guide = await runUseSkill({ skill: PRICE_SKILL }, skills, ctx.signal);
      if (guide.status === 'ok') return outcome(`${observation}\n\n${PRICE_GUIDE_HEADING}\n${guide.observation}`, 'ok');
    }
    return { ...outcome(observation, result.status), ...builtinEffect(toolName, result.status) };
  }

  const tool = toolName as SkillType;
  const isWrite = WRITE_TOOLS.has(tool);
  const denyReason = tool === 'shell'
    ? await shellDenyReason(recordConfig)
    : await denyReasonForFileTool(tool, recordConfig, ctx.fileRoots, ctx.readAnywhere === true)
      ?? (tool === 'file_read' && recordConfig.path?.trim()
        ? await fileReadRefusal(await resolveAgentReadPath(recordConfig.path), recordConfig.path.trim(), recordConfig.listen)
        : null);
  if (denyReason) {
    sendLog(`🔒 [Agent] blocked ${tool}`);
    return outcome(`ERROR: ${denyReason}`, 'error', isWrite);
  }
  const download = tool === 'youtube_download' ? planAgentDownload(recordConfig, ctx.deliversFiles !== false) : null;
  if (download && 'error' in download) return outcome(`ERROR: ${download.error}`, 'error', isWrite && !download.fileHere);
  const skill = tool === 'shell' ? await skillDirForShell(ctx.builtins.skills, recordConfig.skill) : null;
  if (skill && 'error' in skill) {
    logAccess('shell', 'invalid_skill');
    return outcome(`ERROR: ${skill.error}`, 'error', isWrite);
  }
  let shellVia: ReturnType<typeof approvalVia> = 'confirmed';
  let trust: ShellTrust | null = null;
  if (CONFIRM_REQUIRED_TOOLS.has(tool)) {
    const request: ShellConfirmRequest = {
      kind: 'shell',
      command: recordConfig.command ?? '',
      interpreter: shellInterpreter(recordConfig),
      cwd: ctx.workspaceDir,
      ...(skill ? { skill: skill.name } : {}),
    };
    trust = ctx.trustedShell ? await shellTrustFor(request.command, request.interpreter, shellTrustContext(ctx)) : null;
    if (trust && ctx.trustedShell && isTrustedBy(trust, ctx.trustedShell())) {
      shellVia = 'always_allow';
      sendLog(`🔓 [Agent] shell: ${trust.keys.map(trustedCommandLabel).join(', ')} is on the user's always-allow list — running without asking`);
    } else if (ctx.deferShell) {
      const deferred: ShellConfirmRequest = { ...request, ...grantFacts(trust) };
      const tooLong = chatQuestionRefusal(request.command, ctx.deferShell(deferred), ctx.caller?.bot);
      if (tooLong) {
        logAccess('shell', 'too_long');
        sendLog(`🔒 [Agent] shell: refused a ${request.command.length}-character command — the chat question could not show it whole`);
        return outcome(`ERROR: ${tooLong}`, 'error', isWrite);
      }
      logAccess('shell', 'pending', { via: 'chat' });
      return { ...outcome('', 'ok'), deferred };
    } else {
      const segments = splitPlainCommandFor(request.command, request.interpreter, process.platform);
      const asked = {
        ...request,
        ...(action.doing ? { summary: action.doing } : {}),
        ...(segments ? { facts: plainCommandFacts(segments) } : {}),
        ...grantFacts(trust),
      };
      const approved = await ctx.askUser(asked);
      if (!approved) logAccess('shell', refusal(asked), { via: 'confirmation' });
      else shellVia = approvalVia(asked);
      if (!approved && wentRedirected(asked)) {
        sendLog(`🔒 [Agent] the user wrote instead of answering a ${tool} call — not run`);
        return outcome(REDIRECTED_CHANGE, 'error');
      }
      if (!approved && wentUnanswered(asked)) {
        sendLog(`🔒 [Agent] a ${tool} call went unanswered — not run`);
        return outcome(UNANSWERED_CHANGE.replace('Nothing was sent', 'Nothing was run'), 'error', isWrite);
      }
      if (!approved) {
        sendLog(`🔒 [Agent] the user declined a ${tool} call`);
        return outcome('ERROR: The user declined to run this command. Do not retry it or a variation of it — take a different approach, or finish and tell them what you needed to run.', 'error', isWrite);
      }
    }
  }
  const execConfig = download
    ? download.config
    : tool === 'shell'
    ? {
        ...recordConfig,
        ...(process.platform === 'win32' ? {} : { shell: shellInterpreter(recordConfig) }),
        cwd: ctx.workspaceDir,
        ...(skill ? { skillDir: skill.dir } : {}),
        agentRun: 'true',
      }
    : tool === 'file_write'
      ? { ...(await withAgentWritePath(recordConfig)), noClobber: 'true' }
      : tool === 'research'
        ? { ...recordConfig, plannedQuestion: 'true' }
        : tool === 'file_list'
          ? { ...(await withAgentReadPath(tool, recordConfig)), detail: 'true' }
          : await withAgentReadPath(tool, recordConfig);
  let research: ResearchProgress | undefined;
  const { onWeatherChart } = ctx.deps;
  let weatherDrawn = false;
  const progressDeps: FlowExecutorDeps = {
    ...ctx.deps,
    ...(onWeatherChart ? { onWeatherChart: (chart) => { weatherDrawn = true; onWeatherChart(chart); } } : {}),
    ...(tool === 'research' && ctx.asker ? { researchAsker: ctx.asker } : {}),
    onResearchProgress: (progress) => {
      research = progress;
      ctx.onTrace?.({ kind: 'research', turn: step, progress });
    },
  };
  const withResearch = (result: CallOutcome): CallOutcome => (research ? { ...result, research } : result);
  try {
    const permitted = permitsTool(tool);
    if (tool === 'shell') {
      logAccess('shell', permitted ? 'allowed' : disabledReason('shell'), { via: shellVia });
    } else if (!permitted) {
      checkToolAccess(tool, recordConfig.action);
    }
    if (!permitted) return outcome('ERROR: This tool is now disabled in Agent permissions.', 'error', isWrite);
    if (download) logAccess('write', 'allowed', { target: ctx.workspaceDir, operation: 'download' });
    const ran = download ? download.tool : tool;
    if (ctx.signal?.aborted) throw new FlowAbortError();
    const raw = await runTool(ran, execConfig, progressDeps, ctx.remainingMs(), ctx.signal, trust ?? undefined);
    const unwrapped = unwrapStepOutput(ran, raw);
    if (tool === 'research' && ctx.citations) {
      for (const source of parseResearchSources(unwrapped.subVars.sources)) ctx.addresses?.seen(source.link);
      const researched = researchOutcome(unwrapped.output, unwrapped.subVars, ctx.citations);
      ctx.ledger.addObservation(researched.observation);
      return withResearch(researched);
    }
    if (tool === 'file_write' || tool === 'youtube_download') {
      const facts = [unwrapped.subVars.title, unwrapped.subVars.quality, unwrapped.subVars.sizeMb ? `${unwrapped.subVars.sizeMb} MB` : '']
        .map((fact) => (fact ?? '').trim()).filter(Boolean).join(', ');
      const translator = ctx.mcpIndex.handles.find((server) => server.serverId === BUILTIN_TRANSLATE_SERVER_ID)?.handle;
      const extra = tool !== 'youtube_download' ? ''
        : `${facts ? ` Saved: ${maskSecrets(facts, false)}.` : ''}${subtitlesNext(recordConfig.url ?? '', unwrapped.subVars.kind, ctx.deliversFiles !== false, translator)}`;
      const files = String(unwrapped.output).split('\n').map((line) => line.trim()).filter(Boolean);
      if (files.length === 0) return outcome(NO_POST_MEDIA, 'error', isWrite);
      const observation = await savedFilesObservation(files, ctx.keepDocuments, extra, ctx.deliversFiles !== false);
      ctx.ledger.addObservation(observation);
      return outcome(observation, 'ok', isWrite, isWrite);
    }
    const rules = agentResultRules(tool, execConfig, unwrapped.subVars, { weatherDrawn, now: new Date() });
    const built = buildObservation(unwrapped.output, unwrapped.subVars);
    const observation = maskSecrets(rules ? `${built}\n${rules}` : built, LOCAL_SOURCE_TOOLS.has(tool));
    ctx.ledger.addObservation(observation);
    const touched = tool === 'clipboard' && recordConfig.action === 'write';
    return withResearch({ ...outcome(observation, 'ok', isWrite, isWrite), ...(touched ? { touched: true } : {}) });
  } catch (err) {
    if (err instanceof FlowAbortError) throw err;
    if (err instanceof SearchBlockedError) {
      sendLog(`⚠️ [Agent] ${tool} failed: web search is blocked (${err.message})`);
      return withResearch(outcome(`ERROR: ${err.agentObservation}`, 'error', isWrite));
    }
    const message = err instanceof Error ? err.message : String(err);
    sendLog(`⚠️ [Agent] ${tool} failed: ${maskSecrets(message, true)}`);
    const ran = tool === 'shell' && commandRan(err);
    const failed = `ERROR: ${maskSecrets(message, LOCAL_SOURCE_TOOLS.has(tool))}${notFoundHint(tool, err)}${signInHint(err, ctx.mcpIndex)}`;
    if (ran) return { ...outcome(`${clipCommandError(failed)}\n${COMMAND_RAN_NOTE}`, 'error', isWrite), unsure: true };
    const passing = !SUBAGENT_EXCLUDED_SKILLS.has(tool) && !asksAModel(tool, recordConfig) && isPassingFailure(message);
    return withResearch({ ...outcome(failed, 'error', isWrite), ...(passing ? { passing: true } : {}) });
  }
}

export function signInHint(err: unknown, index: McpRuntimeIndex): string {
  if (!(err instanceof SignInPageError)) return '';
  const own = index.handles.filter((server) => server.userData).map((server) => server.handle);
  if (own.length === 0) return '';
  return `\nIf this page is the user's own data in one of their connected services (${own.join(', ')}), read it with call_mcp on that server instead.`;
}
