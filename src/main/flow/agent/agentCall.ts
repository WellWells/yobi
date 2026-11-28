import * as path from 'node:path';
import type { AgentTraceEvent, SkillType } from '../../../shared/types';
import type { ResearchProgress } from '../../../shared/researchProgress';
import type { FlowExecutorDeps } from '../types';
import { executeSkill, execTrustedCalls } from '../skills';
import { unwrapStepOutput } from '../executor';
import { appStoreAgentRules } from '../skills/appStore';
import { FlowAbortError, resolveStepTimeoutMs, withStepTimeout } from '../runtime';
import { sendLog } from '../../helpers';
import { SearchBlockedError } from '../../search/blocked';
import type { SearchAsker } from '../../search/types';
import type { McpRegistry } from '../../mcp';
import type { McpCallAccess } from '../../mcp/mcpTypes';
import { officeViaConnector, shellRunsOfficecli } from '../../office/officeCommand';
import { WORKSPACE_FOLDER, agentReadPathFor, denyReasonForFileTool, withAgentReadPath, withAgentWritePath } from './agentSandbox';
import { sensitiveCommandReason } from './sensitivePaths';
import { isElevated } from './elevation';
import { maskSecrets } from './secretMask';
import { isBuiltinTool, runBuiltinTool } from './agentBuiltins';
import { isAiUsageStatusCommand, runAiUsage } from './agentAiUsage';
import { runUseSkill, skillDirForShell } from './agentSkillTool';
import { PRICE_SKILL } from './agentPrice';
import type { AgentBuiltinTool, BuiltinDeps, FlowSaveRequest, FlowWriteConfirmRequest } from './agentBuiltins';
import { FILES_NOT_DELIVERED, executeMcpProposal } from './mcpAction';
import { NO_POST_MEDIA, planAgentDownload } from './agentDownload';
import type { McpConfirmRequest } from './mcpAction';
import type { McpAction, McpRuntimeIndex } from './mcpTools';
import { CONFIRM_REQUIRED_TOOLS } from './agentTools';
import type { AgentAction } from './agentTools';
import type { EvidenceLedger } from './evidenceLedger';
import type { GoalIntent } from './actionGate';
import { chatQuestionRefusal, shellTextDenyReason, shellWaitDenyReason } from './shellApproval';
import type { ShellApprovalText } from './shellApproval';
import { isTrustedBy, plainCommandFacts, shellTrustFor, splitPlainCommandFor } from './shellTrust';
import type { PlainCommandFacts, ShellTrust, TrustContext, TrustKey } from './shellTrust';
import { trustedCommandLabel } from '../../../shared/trustedCommands';
import { sourcesLine } from './agentCitations';
import type { CitationPool, ResearchSource } from './agentCitations';

export interface ShellConfirmRequest {
  kind: 'shell';
  command: string;
  /** The interpreter the command will be handed to, resolved the way `execShell` resolves it. */
  interpreter: string;
  cwd: string;
  /** The installed skill whose folder the command gets as SKILL_DIR; shown on the confirmation. */
  skill?: string;
  /** The model's title for this step (`doing`), in the user's language: what the dialog leads with. */
  summary?: string;
  /** What the program read off a plain command, so a sentence that does not match it shows. */
  facts?: PlainCommandFacts;
  /** What "always allow" would record; absent when the command cannot be trusted (see shellTrust.ts). */
  trust?: TrustKey[];
  /** The action that keeps "always allow" off this command (`rm`, `send`), said on the question. */
  oneTimeAction?: string;
}

export type AgentConfirmRequest = McpConfirmRequest | FlowWriteConfirmRequest | ShellConfirmRequest;


/**
 * Tools that change something outside this run, so `writesAllFailed` can tell the model to stop
 * claiming success. Counted the same fail-closed way `genericRisk` counts an MCP write: a
 * shell command is assumed to have changed something, because nobody can tell from the outside.
 */
const WRITE_TOOLS = new Set<SkillType>(['shell', 'file_write', 'youtube_download']);

// Tools whose observations also get the high-entropy redactor. `shell` is here because `set`,
// `printenv` and `type .env` are how a model answers config questions, and the output goes to a
// third-party web UI.
const LOCAL_SOURCE_TOOLS = new Set<SkillType>(['file_read', 'clipboard', 'sysinfo', 'shell']);

const AGENT_STEP_ID = 'agent';

const READ_TOOLS = new Set<SkillType>(['file_read', 'file_list']);

/**
 * Added to a read tool's "not found", so the model does not answer from an unrelated document in
 * its place. A tool-result hint, not a prompt rule, so it costs nothing until a read misses.
 */
export const FILE_NOT_FOUND_HINT = `NOT FOUND. Documents/, Downloads/ and Desktop/ are the user's own folders; any other relative path is inside ${WORKSPACE_FOLDER}. Use file_list on the folder to get the exact name. If the file still cannot be found, tell the user it was not found — never answer from a different document in its place.`;

/** The hint line a failed call's observation ends with, or ''. */
export function notFoundHint(tool: SkillType, err: unknown): string {
  if (!READ_TOOLS.has(tool)) return '';
  const code = (err as { code?: unknown } | null)?.code;
  const message = err instanceof Error ? err.message : String(err);
  const missing = code === 'ENOENT' || code === 'ENOTDIR' || /\bENOENT\b/.test(message);
  return missing ? `\n${FILE_NOT_FOUND_HINT}` : '';
}

/**
 * Why this shell call is refused before the user is asked, or null. The elevation check is exact
 * (a child inherits the parent token); the command scan is best-effort (env vars or renames defeat
 * it), so `secretMask` remains the backstop.
 */
async function shellDenyReason(config: Record<string, string>): Promise<string | null> {
  const textReason = shellTextDenyReason(config, process.platform);
  if (textReason) return textReason;
  const waitReason = shellWaitDenyReason(config.command ?? '');
  if (waitReason) return waitReason;
  if (await isElevated()) {
    return 'refused: this app is running with administrator rights, and a command started from here would inherit them. The agent will not run shell commands as administrator. Do not retry it — tell the user to restart the app normally if they want you to run commands.';
  }
  return sensitiveCommandReason(config.command ?? '');
}

/** What a confirmation says about "always allow": what it would record, or why it is not offered. */
function grantFacts(trust: ShellTrust | null): Pick<ShellConfirmRequest, 'trust' | 'oneTimeAction'> {
  if (trust?.oneTimeAction) return { oneTimeAction: trust.oneTimeAction };
  return trust?.keys.length ? { trust: trust.keys } : {};
}

/** What the trust check reads a shell call against: the workspace it runs in, and the agent's roots. */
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

export async function runTool(
  tool: SkillType,
  config: Record<string, string>,
  deps: FlowExecutorDeps,
  budgetRemainingMs: number,
  signal?: AbortSignal,
  trust?: ShellTrust,
): Promise<string> {
  const timeoutMs = Math.max(10_000, Math.min(resolveStepTimeoutMs(tool, deps, config), budgetRemainingMs));
  // A command that can be trusted runs as the programs the check resolved, not through the shell:
  // cmd would look in the working directory first, where file_write may have put a same-named .bat.
  if (tool === 'shell' && trust) {
    return execTrustedCalls(trust.calls, {
      command: config.command ?? '',
      cwd: config.cwd ?? '',
      ...(config.skillDir ? { skillDir: config.skillDir } : {}),
      timeoutMs,
      ...(signal ? { signal } : {}),
    });
  }
  // `withStepTimeout` does not cancel abandoned work, so skills that honour an AbortSignal get it
  // directly. For `shell` this kills only the direct child; detached processes (`start /b`,
  // `Start-Process`) survive.
  if (tool === 'llm' || tool === 'shell') {
    return executeSkill(tool, AGENT_STEP_ID, config, deps, timeoutMs, signal);
  }
  // The downloaders stop on a signal but never read `timeoutMs`: the step's time, capped by what
  // the run has left, aborts them, and so does the user's stop.
  if (tool === 'youtube_download' || tool === 'x_media') {
    const own = new AbortController();
    const stop = (): void => own.abort();
    if (signal?.aborted) stop();
    signal?.addEventListener('abort', stop, { once: true });
    try {
      return await withStepTimeout(executeSkill(tool, AGENT_STEP_ID, config, deps, timeoutMs, own.signal), timeoutMs, tool, stop, signal);
    } finally {
      signal?.removeEventListener('abort', stop);
    }
  }
  return withStepTimeout(
    executeSkill(tool, AGENT_STEP_ID, config, deps, timeoutMs),
    timeoutMs,
    tool,
    undefined,
    signal,
  );
}

function buildObservation(output: string, subVars: Record<string, string>): string {
  const extras = Object.entries(subVars)
    .filter(([key, value]) => value && value !== output && key !== 'isFailed' && key !== 'transcript')
    .map(([key, value]) => `${key}=${value.length > 200 ? `${value.slice(0, 200)}…` : value}`);
  return extras.length > 0 ? `${output}\n[fields] ${extras.join('; ')}` : output;
}

/** Everything one tool call needs from the run around it, and nothing it may change. */
export interface CallContext {
  deps: FlowExecutorDeps;
  mcpIndex: McpRuntimeIndex;
  mcpRegistry: McpRegistry | null;
  ledger: EvidenceLedger;
  runId: string;
  /** Read when the call starts: a resumed run may restate the intent on its first action. */
  intent: () => GoalIntent | null;
  /** The user's answers to this run's questions, which may allow what the intent did not. */
  askAnswers: readonly string[];
  /** The latest of those answers picked its question's first choice. */
  askPickedFirst?: boolean;
  gate: { blocked: number; autoContext: number };
  unattended: boolean;
  askUser: (request: AgentConfirmRequest) => Promise<boolean>;
  /**
   * A shell call is not confirmed here but handed back as `deferred`: the run pauses with this
   * question in the chat and runs the stored command when the answer approves it (a bot run).
   */
  deferShell?: (request: ShellConfirmRequest) => ShellApprovalText;
  /**
   * The programs and actions the user let run without asking. Only the user's own runs pass it: a
   * desktop run, and a bot run of the owner's account, which asks in its chat for anything else
   * and may add to it from there. Anyone else's bot run asks every time.
   */
  trustedShell?: () => readonly TrustKey[];
  /** Likewise for a connector change that needs confirming (the owner's own bot chat; a list: only those connectors). */
  deferChanges?: boolean | readonly string[];
  /** Shared by every call of the run: `build_flow` reads the assessment `assess_flow` left there. */
  builtins: BuiltinDeps;
  fileRoots: string[];
  /** Resolved once per run: where a shell command runs and what its confirmation shows. */
  workspaceDir: string;
  remainingMs: () => number;
  /** Keeps pictures a built-in connector saved (the metro map) for the answer. */
  keepPictures?: (files: readonly string[]) => Promise<void>;
  /** Keeps lyrics outside the observations and history the model can read. */
  keepDisplayText?: (text: string) => void;
  /** Keeps files a built-in connector's call wrote (an edited spreadsheet) for the answer. */
  keepDocuments?: (files: readonly string[]) => Promise<void>;
  /** False when the chat cannot receive files (no `documents` scope): saved-file observations say so. */
  deliversFiles?: boolean;
  /** A run that may not read this computer's files: what its connector calls may still read. */
  callAccess?: () => McpCallAccess;
  /** The office connector's handle when it is in the run: officecli then never goes through shell. */
  officeServer?: string;
  onTrace?: (event: AgentTraceEvent) => void;
  signal?: AbortSignal;
  /** The run's one numbering of research sources (see `agentCitations.ts`). */
  citations?: CitationPool;
  /**
   * The user a research answers: its query is keywords the model wrote, in whatever language finds
   * the pages, but the answer is to the user's words and in their language. A helper has none.
   */
  asker?: SearchAsker;
}

export interface CallOutcome {
  observation: string;
  status: 'ok' | 'error';
  /** The call was a change (attempted, whether or not it ran). */
  write: boolean;
  /** A change that happened. */
  landed: boolean;
  /** Held back only until something is looked at — the identical call may pass afterwards. */
  transientBlock: boolean;
  /** A research call's checklist as it ended, kept on the record so a reopened run shows it. */
  research?: ResearchProgress;
  /** Nothing ran: this shell command, change or held flow waits for the user's answer to a question. */
  deferred?: ShellConfirmRequest | McpConfirmRequest | FlowSaveRequest;
  /** research: the cited answer alone, in the run's numbering — what `deliver` hands the user. */
  answer?: string;
  /** research: some searches were refused, so the answer rests on fewer sources than usual. */
  partial?: boolean;
  /** research: the answer is in another language than the user wrote in, so it is never handed over as is. */
  foreign?: boolean;
  /** research: the answer cites none of the pages it read — it found nothing usable (`RESEARCH_UNSOURCED_NOTE`). */
  unsourced?: boolean;
}

/**
 * A field beside a research answer that cites none of the pages read. Every stored answer like that
 * said it found nothing, and every found answer cited a page, so the missing citation is the signal,
 * whatever language the answer is in. The run does not end on it: the model reads this and decides.
 */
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

/**
 * A research result as the model reads it: the answer in the run's numbering, one SOURCES line
 * naming each number's page, then the other fields. The JSON source list is not repeated — cut at
 * 200 characters it named one page and a half.
 */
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

/** The name a run's price search took for mistyped, kept for the run's later searches. */
const mistypedNames = new WeakMap<BuiltinDeps, string>();

/**
 * The result that says a name looks mistyped is the first one; the model then searches the right
 * name and answers from that second result, where nothing says so any more (a live run dropped
 * the remark). So every later search of the run carries it again, beside the result it answers from.
 */
function withMistypedReminder(observation: string, query: string, run: BuiltinDeps): string {
  const corrected = /^\{"typed":"((?:[^"\\]|\\.)+)","query":"((?:[^"\\]|\\.)+)"/.exec(observation);
  if (corrected) {
    mistypedNames.set(run, corrected[1]);
    // Before the result, where it is read first: at the end of the notes it went unsaid.
    return `MISTYPED NAME: the user typed "${corrected[1]}"; the shops spell it "${corrected[2]}", and these are the results for "${corrected[2]}". The answer must say so in one line right after the verdict (the name as typed, the name searched, and that typing the exact name finds more shops and more precise prices), and must write the product's name as the titles do.\n\n${observation}`;
  }
  const typed = mistypedNames.get(run);
  if (!typed || typed === query) return observation;
  return `${observation}\n\nREMINDER: the user typed "${typed}", which the shops read as a misspelling of the name searched here. The answer must say so in one line right after the verdict: the name as typed, the name searched for, and that typing the exact name finds more shops and more precise prices.`;
}

function outcome(observation: string, status: 'ok' | 'error', write = false, landed = false): CallOutcome {
  return { observation, status, write, landed, transientBlock: false };
}

/**
 * A file a tool saved: kept with the run (it goes out with the answer, and the next turn lists it
 * among that answer's files) and named by its path in the workspace, never the absolute path,
 * which carries the account name.
 */
export async function savedFileObservation(file: string, keep: ((files: readonly string[]) => Promise<void>) | undefined, extra = '', delivered = true): Promise<string> {
  return savedFilesObservation([file], keep, extra, delivered);
}

/** Several files one call saved (a post's photos and videos), each named as `savedFileObservation` names one. */
export async function savedFilesObservation(files: readonly string[], keep: ((files: readonly string[]) => Promise<void>) | undefined, extra = '', delivered = true): Promise<string> {
  await keep?.(files).catch(() => undefined);
  const shown = await Promise.all(files.map(async (file) => `"${(await agentReadPathFor(file)) ?? path.basename(file)}"`));
  const them = shown.length === 1 ? 'it' : 'them';
  const delivery = delivered ? `${shown.length === 1 ? 'It goes' : 'They go'} out with your answer by itself.` : FILES_NOT_DELIVERED;
  return `Saved ${shown.join(', ')} in ${WORKSPACE_FOLDER}; other tools take ${them} by that path. ${delivery}${extra}`;
}

/**
 * Runs one validated call: a connector tool through the action gate, a flow builder or `delegate`,
 * or a built-in skill inside its sandbox. `step` is the scratch step the result will be filed under,
 * which is also the trace row its stages land on.
 */
export async function runCall(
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
      confirm: (request: McpConfirmRequest) => ctx.askUser(request),
      ...(ctx.deferChanges ? { deferChanges: ctx.deferChanges } : {}),
      onStage: (label) => stage(label),
      ...(ctx.keepPictures ? { keepPictures: ctx.keepPictures } : {}),
      ...(ctx.keepDisplayText ? { keepDisplayText: ctx.keepDisplayText } : {}),
      ...(ctx.keepDocuments ? { keepDocuments: ctx.keepDocuments } : {}),
      ...(ctx.callAccess ? { callAccess: ctx.callAccess } : {}),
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
    };
  }

  const toolName = action.tool ?? '';
  // A remembered status alias still uses the sealed operation, including resumed bot approvals.
  // namedTools is host-owned and only includes ai_usage when local + shell rights are present.
  // Refused before its confirmation: the connector runs the same program inside the workspace folder.
  if (toolName === 'shell' && ctx.officeServer && shellRunsOfficecli(recordConfig.command)) {
    sendLog('↪️ [Agent] shell officecli refused — the office connector runs it');
    return outcome(`ERROR: ${officeViaConnector(ctx.officeServer)}`, 'error');
  }
  if (toolName === 'shell' && ctx.builtins.skills?.namedTools?.ai_usage && isAiUsageStatusCommand(recordConfig)) {
    const result = await runAiUsage({}, ctx.builtins);
    sendLog('🔎 [Agent] fixed AI status query: using the background usage operation');
    return outcome(result.observation, result.status);
  }
  if (isBuiltinTool(toolName)) {
    const result = await runBuiltinTool(toolName as AgentBuiltinTool, recordConfig, ctx.builtins, step);
    if (result.deferred) return { ...outcome('', 'ok'), deferred: result.deferred };
    if (result.status === 'error') sendLog(`⚠️ [Agent] ${toolName}: ${result.observation.slice(0, 160)}`);
    if (result.sources?.length && ctx.citations) {
      // Its linked markers join the run's numbering, as research's do, so the answer cites them.
      const { text, cited } = ctx.citations.absorb(result.observation, result.sources);
      return outcome([text, sourcesLine(cited)].filter(Boolean).join('\n'), result.status);
    }
    // The model went straight to the tool: its guide (how to narrow, what to show, which links)
    // comes with the first result, so the answer follows it without a turn spent loading it.
    const skills = ctx.builtins.skills;
    const priced = toolName === 'price_search' && result.status === 'ok';
    const observation = priced ? withMistypedReminder(result.observation, recordConfig.query ?? '', ctx.builtins) : result.observation;
    if (priced && skills && skills.entries.some((entry) => entry.name === PRICE_SKILL) && !skills.loaded.includes(PRICE_SKILL)) {
      const guide = await runUseSkill({ skill: PRICE_SKILL }, skills, ctx.signal);
      if (guide.status === 'ok') return outcome(`${observation}\n\n${PRICE_GUIDE_HEADING}\n${guide.observation}`, 'ok');
    }
    return outcome(observation, result.status);
  }

  const tool = toolName as SkillType;
  // Counted before the call, and counted even when it is refused. `writesAllFailed` is what
  // stops a run whose only side effect never happened from reporting it as done, and a
  // refusal is exactly the case where the user has only the agent's word for it.
  const isWrite = WRITE_TOOLS.has(tool);
  const denyReason = tool === 'shell'
    ? await shellDenyReason(recordConfig)
    : await denyReasonForFileTool(tool, recordConfig, ctx.fileRoots);
  if (denyReason) {
    sendLog(`🔒 [Agent] blocked ${tool}: ${denyReason}`);
    return outcome(`ERROR: ${denyReason}`, 'error', isWrite);
  }
  // A download runs the downloader its link belongs to, with the destination pinned (agentDownload.ts).
  const download = tool === 'youtube_download' ? planAgentDownload(recordConfig) : null;
  if (download && 'error' in download) return outcome(`ERROR: ${download.error}`, 'error', isWrite);
  // Resolved before the user is asked: a skill that does not exist is the model's mistake to fix,
  // not a question for them, and what the dialog names is what the command will get.
  const skill = tool === 'shell' ? await skillDirForShell(ctx.builtins.skills, recordConfig.skill) : null;
  if (skill && 'error' in skill) return outcome(`ERROR: ${skill.error}`, 'error', isWrite);
  let trust: ShellTrust | null = null;
  if (CONFIRM_REQUIRED_TOOLS.has(tool)) {
    const request: ShellConfirmRequest = {
      kind: 'shell',
      command: recordConfig.command ?? '',
      interpreter: shellInterpreter(recordConfig),
      cwd: ctx.workspaceDir,
      ...(skill ? { skill: skill.name } : {}),
    };
    // Only where a grant can exist: a run without the list (a bot account other than the owner, a
    // helper) is asked, and runs through the shell.
    trust = ctx.trustedShell ? await shellTrustFor(request.command, request.interpreter, shellTrustContext(ctx)) : null;
    if (trust && ctx.trustedShell && isTrustedBy(trust, ctx.trustedShell())) {
      sendLog(`🔓 [Agent] shell: ${trust.keys.map(trustedCommandLabel).join(', ')} is on the user's always-allow list — running without asking`);
    } else if (ctx.deferShell) {
      // The owner's chat question offers "always allow" for what the check could vouch for.
      const deferred: ShellConfirmRequest = { ...request, ...grantFacts(trust) };
      // Refused here, not after the user said yes: a command that is never going to run must not
      // be put to them, and a question the chat cannot show whole must not be asked.
      const tooLong = chatQuestionRefusal(request.command, ctx.deferShell(deferred));
      if (tooLong) {
        sendLog(`🔒 [Agent] shell: refused a ${request.command.length}-character command — the chat question could not show it whole`);
        return outcome(`ERROR: ${tooLong}`, 'error', isWrite);
      }
      return { ...outcome('', 'ok'), deferred };
    } else {
      const segments = splitPlainCommandFor(request.command, request.interpreter, process.platform);
      const approved = await ctx.askUser({
        ...request,
        ...(action.doing ? { summary: action.doing } : {}),
        ...(segments ? { facts: plainCommandFacts(segments) } : {}),
        ...grantFacts(trust),
      });
      if (!approved) {
        sendLog(`🔒 [Agent] the user declined a ${tool} call`);
        return outcome('ERROR: The user declined to run this command. Do not retry it or a variation of it — take a different approach, or finish and tell them what you needed to run.', 'error', isWrite);
      }
    }
  }
  // Injected after validation so the model cannot set them: shell runs in the workspace, and
  // `noClobber` keeps an unconfirmed file_write from replacing an existing user file.
  // On macOS/Linux the shell is the interpreter the confirmation showed, resolved once, not re-read.
  // `skillDir` likewise: SKILL_DIR is the folder resolved above, never a path the model wrote.
  const execConfig = download
    ? download.config
    : tool === 'shell'
    ? {
        ...recordConfig,
        ...(process.platform === 'win32' ? {} : { shell: shellInterpreter(recordConfig) }),
        cwd: ctx.workspaceDir,
        ...(skill ? { skillDir: skill.dir } : {}),
      }
    : tool === 'file_write'
      ? { ...(await withAgentWritePath(recordConfig)), noClobber: 'true' }
      // The agent already read the goal and wrote this question: a quick research skips its own
      // planner (BYOK plans often time out and are thrown away).
      : tool === 'research'
        ? { ...recordConfig, plannedQuestion: 'true' }
        // The read runs on the path the sandbox just checked, never on a second resolution of it.
        : await withAgentReadPath(tool, recordConfig);
  let research: ResearchProgress | undefined;
  const progressDeps: FlowExecutorDeps = {
    ...ctx.deps,
    ...(tool === 'research' && ctx.asker ? { researchAsker: ctx.asker } : {}),
    onResearchProgress: (progress) => {
      research = progress;
      ctx.onTrace?.({ kind: 'research', turn: step, progress });
    },
  };
  const withResearch = (result: CallOutcome): CallOutcome => (research ? { ...result, research } : result);
  try {
    const ran = download ? download.tool : tool;
    const raw = await runTool(ran, execConfig, progressDeps, ctx.remainingMs(), ctx.signal, trust ?? undefined);
    const unwrapped = unwrapStepOutput(ran, raw);
    if (tool === 'research' && ctx.citations) {
      const researched = researchOutcome(unwrapped.output, unwrapped.subVars, ctx.citations);
      ctx.ledger.addObservation(researched.observation);
      return withResearch(researched);
    }
    if (tool === 'file_write' || tool === 'youtube_download') {
      const facts = [unwrapped.subVars.title, unwrapped.subVars.quality, unwrapped.subVars.sizeMb ? `${unwrapped.subVars.sizeMb} MB` : '']
        .map((fact) => (fact ?? '').trim()).filter(Boolean).join(', ');
      // The download's own summary names the absolute path; the facts say what was saved.
      const extra = tool === 'youtube_download' && facts ? ` Saved: ${maskSecrets(facts, false)}.` : '';
      const files = String(unwrapped.output).split('\n').map((line) => line.trim()).filter(Boolean);
      if (files.length === 0) return outcome(NO_POST_MEDIA, 'error', isWrite);
      const observation = await savedFilesObservation(files, ctx.keepDocuments, extra, ctx.deliversFiles !== false);
      ctx.ledger.addObservation(observation);
      return outcome(observation, 'ok', isWrite, isWrite);
    }
    const rules = tool === 'app_store' ? appStoreAgentRules(unwrapped.subVars) : '';
    const built = buildObservation(unwrapped.output, unwrapped.subVars);
    const observation = maskSecrets(rules ? `${built}\n${rules}` : built, LOCAL_SOURCE_TOOLS.has(tool));
    ctx.ledger.addObservation(observation);
    return withResearch(outcome(observation, 'ok', isWrite, isWrite));
  } catch (err) {
    if (err instanceof FlowAbortError) throw err;
    // The user-facing "try again in a few minutes" reads to a model as "retry now", so it gets
    // its own observation.
    if (err instanceof SearchBlockedError) {
      sendLog(`⚠️ [Agent] ${tool} failed: web search is blocked (${err.message})`);
      return withResearch(outcome(`ERROR: ${err.agentObservation}`, 'error', isWrite));
    }
    const message = err instanceof Error ? err.message : String(err);
    // Masked like the success branch: on any non-zero exit `promisify(exec)` rejects with the
    // whole command line plus stderr.
    sendLog(`⚠️ [Agent] ${tool} failed: ${maskSecrets(message, true)}`);
    return withResearch(outcome(`ERROR: ${maskSecrets(message, LOCAL_SOURCE_TOOLS.has(tool))}${notFoundHint(tool, err)}`, 'error', isWrite));
  }
}
