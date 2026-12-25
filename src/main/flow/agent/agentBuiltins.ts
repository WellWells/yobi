import { checkFlowSave } from './agentAccessLog';
import type {
  AgentFlowRecipient, AgentStageLabel, FlowAssessment, FlowBuildEvent, FlowBuildIssue, FlowBuildPhase,
  FlowDefinition,FlowExecutionResult, TriggerType,
} from '../../../shared/types';
import { describeRecipientSetup, withRecipientQuestion } from '../../../shared/botRecipientQuestion';
import type { RecipientDirectory } from '../../../shared/botRecipients';
import type { TurnWidget } from '../../../shared/widgets/turnWidgets';
import { lazyRecipients, recipientWording } from '../botRecipientDirectory';
import { assessFlowSupport } from '../flowGenerator';
import { BUILD_DECLINED, runFlowBuild } from '../flowBuild';
import type { FlowRef } from '../flowEdit';
import { FlowAbortError } from '../runtime';
import { sendLog } from '../../helpers';
import type { FlowExecutorDeps } from '../types';
import { buildHoldReason, describeSavedFlow, fileStepsOutsideSandbox, holdingSave, oneTimeMomentPassed, sensitiveTypesOf } from './agentFlowShared';
import type { SavedFlowState } from './agentFlowShared';
import { localIsoMinute, oneTimeRunAt } from '../../../shared/flowRunAt';
import type { McpConfirmRequest } from './mcpAction';
import type { FlowHold, FlowSaveRequest, FlowWriteConfirmRequest } from './agentFlowShared';
import { runEditFlowTool } from './agentFlowEdit';
import { REDIRECTED_CHANGE, wentRedirected } from './confirmUnanswered';
import { RUN_FLOW_LINE, runRunFlowTool } from './agentFlowRun';
import { DRAW_IMAGE_BRIEF, DRAW_IMAGE_LINE, runDrawImage } from './agentDrawImage';
import type { DrawImage } from './agentDrawImage';
import { IMAGE_SEARCH_BRIEF, IMAGE_SEARCH_LINE, runImageSearch } from './agentImageSearch';
import type { SearchImages } from './agentImageSearch';
import { AGODA_REVIEWS_BRIEF, AGODA_REVIEWS_LINE, runAgodaReviews } from './agentAgoda';
import { EXPORT_FILE_BRIEF, EXPORT_FILE_LINE, runExportFile } from './agentExportFile';
import type { ExportFile } from './agentExportFile';
import { MOVIE_INFO_LINE, movieInfoDeps, runMovieInfo } from './agentMovie';
import { PRICE_SEARCH_LINE, runPriceSearchTool } from './agentPrice';
import { AI_USAGE_LINE, runAiUsage } from './agentAiUsage';
import type { AiUsageContext } from './agentAiUsage';
import type { ResearchSource } from './agentCitations';
import { USE_SKILL_LINE, runUseSkill } from './agentSkillTool';
import type { SkillRunState } from './agentSkillTool';
import { KB_SEARCH_LINE, knowledgeBrief, runKnowledgeSearch } from './agentKnowledge';
import { isLegalTool, legalConfigKeys, legalRequiredFields, legalToolLine, runLegalTool } from './agentLegal';
import type { LegalEvidence } from '../../legalResearch/legalEvidence';
import type { KnowledgeScopeEntry } from './agentKnowledge';
import type { SearchAsker } from '../../search/types';

export type { FlowSaveRequest, FlowWriteConfirmRequest } from './agentFlowShared';

export const AGENT_BUILTIN_TOOLS = ['assess_flow', 'build_flow', 'edit_flow', 'run_flow', 'delegate', 'draw_image', 'image_search', 'agoda_reviews', 'export_file', 'use_skill', 'movie_info', 'price_search', 'ai_usage', 'kb_search', 'statute', 'court_search', 'court_read', 'legal_source'] as const;

export type AgentBuiltinTool = typeof AGENT_BUILTIN_TOOLS[number];

const BUILTIN_SET = new Set<string>(AGENT_BUILTIN_TOOLS);

export function isBuiltinTool(name: string): name is AgentBuiltinTool {
  return BUILTIN_SET.has(name);
}

export interface BuiltinDeps extends AiUsageContext {
  deps: FlowExecutorDeps;
  providerUrl: string;
  saveFlow?: (flow: FlowDefinition) => Promise<FlowDefinition>;
  replaceFlow?: (flow: FlowDefinition) => Promise<FlowDefinition>;
  listFlows?: () => readonly FlowDefinition[];
  recentFlows?: FlowRef[];
  userWords?: () => string;
  recipients?: RecipientDirectory;
  confirm?: (request: FlowWriteConfirmRequest | McpConfirmRequest) => Promise<boolean>;
  holdFlows?: FlowHold;
  runFlow?: (flowId: string, inputs: Record<string, string>) => Promise<FlowExecutionResult>;
  enableFlow?: (flowId: string) => Promise<FlowDefinition | null>;
  assessed: FlowAssessment | null;
  remainingMs?: () => number;
  signal?: AbortSignal;
  onStage?: (label: AgentStageLabel, detail?: string) => void;
  onBuild?: (event: FlowBuildEvent) => void;
  runSubagent?: (task: string, step: number) => Promise<BuiltinOutcome>;
  legal?: LegalEvidence;
  onWidget?: (widget: TurnWidget) => void;
  drawImage?: DrawImage;
  drawCalls?: number;
  searchImages?: SearchImages;
  imageSearchCalls?: number;
  exportFile?: ExportFile;
  exportCalls?: number;
  officeServer?: string;
  skills?: SkillRunState;
  knowledge?: readonly KnowledgeScopeEntry[];
  asker?: SearchAsker;
}

const MIN_BUILTIN_TIMEOUT_MS = 30_000;

function budgetedDeps(ctx: BuiltinDeps): FlowExecutorDeps {
  if (!ctx.remainingMs) return ctx.deps;
  const base = ctx.deps.getResponseTimeoutMs?.();
  const remaining = ctx.remainingMs();
  const ceiling = base === undefined ? remaining : Math.min(base, remaining);
  return { ...ctx.deps, getResponseTimeoutMs: () => Math.max(MIN_BUILTIN_TIMEOUT_MS, ceiling) };
}

const DELEGATE_LINE = '- "delegate": Hand a READ-ONLY part that needs SEVERAL steps (find, then read) to a subagent with a fresh context, one per independent part, together in "call_tools". A call you can already name goes in "call_tools" itself. It never changes anything or asks the user. config keys: "task" (self-contained, as it sees nothing else: what to find, what you already checked and found, what to report; REQUIRED) → returns: its written findings.';

const FLOW_TOOL_LINES = [
  '- "assess_flow": Can Yobi AUTOMATE this as a saved flow, and how? Read-only. config keys: "goal" (what to automate, user\'s words; REQUIRED) → returns: verdict, outline, gaps, questions.',
  '- "build_flow": SAVE a new flow, OFF for review; ONE-TIME ones (anything LATER) go ON when approved, never wait. Call "assess_flow" first; ask what it lacks. config keys: "goal" (request + replies; REQUIRED) → returns: name, steps, checks.',
  '- "edit_flow": Change a flow the user has (never build a copy); saves over it once they approve. Bot tokens and chat IDs are already set — never ask for them. config keys: "change" (user\'s words; REQUIRED), "flow" (its name; omit = the last one in this chat) → returns: what changed. "run_flow" (same "flow") test-runs it once.',
];

export function buildBuiltinCatalog(
  includeDelegate = false,
  includeFlows = true,
  includePictures = false,
  includeHotelReviews = false,
  includeDocuments = false,
  includeSkills = false,
  knowledge: readonly KnowledgeScopeEntry[] = [],
  includeImageSearch = false,
): string {
  return [
    ...(includeFlows ? FLOW_TOOL_LINES : []),
    ...(includeDelegate ? [DELEGATE_LINE] : []),
    ...(includePictures ? [DRAW_IMAGE_BRIEF] : []),
    ...(includeImageSearch ? [IMAGE_SEARCH_BRIEF] : []),
    ...(includeHotelReviews ? [AGODA_REVIEWS_BRIEF] : []),
    ...(includeDocuments ? [EXPORT_FILE_BRIEF] : []),
    ...(includeSkills ? [USE_SKILL_LINE] : []),
    ...(knowledge.length > 0 ? [knowledgeBrief(knowledge)] : []),
  ].join('\n');
}

export function builtinToolEntry(tool: AgentBuiltinTool): string {
  if (tool === 'draw_image') return DRAW_IMAGE_LINE;
  if (tool === 'image_search') return IMAGE_SEARCH_LINE;
  if (tool === 'agoda_reviews') return AGODA_REVIEWS_LINE;
  if (tool === 'export_file') return EXPORT_FILE_LINE;
  if (tool === 'delegate') return DELEGATE_LINE;
  if (tool === 'use_skill') return USE_SKILL_LINE;
  if (tool === 'run_flow') return RUN_FLOW_LINE;
  if (tool === 'movie_info') return MOVIE_INFO_LINE;
  if (tool === 'price_search') return PRICE_SEARCH_LINE;
  if (tool === 'ai_usage') return AI_USAGE_LINE;
  if (tool === 'kb_search') return KB_SEARCH_LINE;
  if (isLegalTool(tool)) return legalToolLine(tool);
  return FLOW_TOOL_LINES.find((line) => line.startsWith(`- "${tool}"`)) ?? '';
}

export function builtinRequiredFields(tool: AgentBuiltinTool): string[] {
  if (tool === 'delegate') return ['task'];
  if (tool === 'edit_flow') return ['change'];
  if (tool === 'draw_image') return ['prompt'];
  if (tool === 'image_search') return ['query'];
  if (tool === 'agoda_reviews') return ['url'];
  if (tool === 'export_file') return ['format'];
  if (tool === 'use_skill') return ['skill'];
  if (tool === 'movie_info') return ['title'];
  if (tool === 'price_search') return ['query'];
  if (isLegalTool(tool)) return legalRequiredFields(tool);
  return tool === 'assess_flow' || tool === 'build_flow' ? ['goal'] : [];
}

export function builtinConfigKeys(tool: AgentBuiltinTool): string[] {
  if (tool === 'draw_image') return ['prompt', 'provider'];
  if (tool === 'image_search') return ['query', 'count'];
  if (tool === 'agoda_reviews') return ['url', 'question'];
  if (tool === 'export_file') return ['format', 'content', 'title', 'file', 'crop', 'width', 'track', 'burn'];
  if (tool === 'use_skill') return ['skill', 'file', 'page', 'run', 'args', 'stdin'];
  if (tool === 'run_flow') return ['flow', 'inputs'];
  if (tool === 'movie_info') return ['title', 'year', 'id'];
  if (tool === 'price_search') return ['query', 'exclude', 'minPrice', 'maxPrice', 'sort', 'limit', 'stores'];
  if (tool === 'kb_search') return ['query', 'base', 'files'];
  if (isLegalTool(tool)) return legalConfigKeys(tool);
  return tool === 'edit_flow' ? ['change', 'flow'] : builtinRequiredFields(tool);
}

const ASSESS_OBSERVATION_LIMIT = 1_500;

const VERDICT_TEXT: Record<FlowAssessment['verdict'], string> = {
  full: 'Yobi can automate all of this.',
  partial: 'Yobi can automate part of this.',
  none: 'Yobi has no skill that can do this.',
};

const TRIGGER_TEXT: Record<TriggerType, string> = {
  cron: 'It runs on a schedule, by itself, in the background.',
  hotkey: 'It runs when the user presses a global keyboard shortcut.',
  bot: 'It runs when the user sends the bot a /command.',
  chat: 'It runs when the user types a /command in this chat.',
  manual: 'It runs when the user presses Run.',
  system: 'It runs when the user signs in to the computer or unlocks it, Yobi starts, the computer wakes, or the screen locks.',
  file: 'It runs once for each new file that appears in a folder on this computer.',
  message: 'It runs when someone writes in a LINE chat on this computer, or a Telegram group the bot is in, that it listens to.',
};

export function renderAssessment(assessment: FlowAssessment, setup: readonly string[] = []): string {
  const lines = [VERDICT_TEXT[assessment.verdict], TRIGGER_TEXT[assessment.trigger]];
  if (assessment.outline.length > 0) {
    lines.push('', 'The flow would:');
    assessment.outline.forEach((step, index) => lines.push(`${index + 1}. ${step}`));
  }
  if (assessment.gaps.length > 0) {
    lines.push('', 'Not covered:');
    assessment.gaps.forEach((gap) => lines.push(`- ${gap}`));
  }
  if (setup.length > 0) {
    lines.push('', 'ALREADY SET UP IN YOBI — never ask the user for a bot token, a chat ID or a password:');
    setup.forEach((line) => lines.push(`- ${line}`));
  }
  if (assessment.questions.length > 0) {
    lines.push('', 'MISSING — ask the user these before building, in one message:');
    assessment.questions.forEach((question, index) => lines.push(`${index + 1}. ${question}`));
  }
  const text = lines.join('\n');
  return text.length > ASSESS_OBSERVATION_LIMIT ? `${text.slice(0, ASSESS_OBSERVATION_LIMIT)}…` : text;
}

const PHASE_STAGE: Record<FlowBuildPhase, AgentStageLabel> = {
  understand: 'analyzing',
  discover: 'discovering',
  plan: 'planning',
  build: 'building',
  verify: 'verifying',
};

function buildReporter(ctx: BuiltinDeps, held = false): ((event: FlowBuildEvent) => void) | undefined {
  if (!ctx.onStage && !ctx.onBuild) return undefined;
  return (event: FlowBuildEvent) => {
    if (!(held && event.kind === 'done')) ctx.onBuild?.(event);
    if (event.kind === 'phase' && event.status === 'active') ctx.onStage?.(PHASE_STAGE[event.phase]);
  };
}

export interface BuiltinOutcome {
  observation: string;
  status: 'ok' | 'error';
  deferred?: FlowSaveRequest;
  sources?: ResearchSource[];
}

function userWordsOf(fallback: string, ctx: BuiltinDeps): string {
  return ctx.userWords?.() ?? fallback;
}

async function runAssess(goal: string, ctx: BuiltinDeps): Promise<BuiltinOutcome> {
  ctx.onStage?.('analyzing');
  const result = await assessFlowSupport(goal, budgetedDeps(ctx), { providerUrl: ctx.providerUrl });
  if (!result.ok) return { observation: `ERROR: ${result.error}`, status: 'error' };
  let assessment = result.assessment;
  let setup: string[] = [];
  if (assessment.skills.includes('bot')) {
    const directory = await lazyRecipients(ctx.recipients)();
    assessment = withRecipientQuestion(assessment, userWordsOf(goal, ctx), directory, recipientWording());
    setup = describeRecipientSetup(directory);
  }
  ctx.assessed = assessment;
  return { observation: renderAssessment(assessment, setup), status: 'ok' };
}

export function askFirstReason(assessed: FlowAssessment | null): string | null {
  if (!assessed || assessed.questions.length === 0) return null;
  const list = assessed.questions.map((question, index) => `${index + 1}. ${question}`).join(' ');
  return `The assessment could not work out: ${list} Ask the user with "${'ask_user'}" and wait for their answer. Do not build with a value you chose for them.`;
}

async function runBuild(goal: string, ctx: BuiltinDeps): Promise<BuiltinOutcome> {
  if (!ctx.saveFlow) {
    return { observation: 'ERROR: This run cannot save flows. Tell the user what the flow would do instead.', status: 'error' };
  }
  if (!ctx.assessed) {
    const assessed = await runAssess(goal, ctx);
    if (assessed.status === 'error') return assessed;
  }
  if (ctx.assessed?.verdict === 'none') {
    return {
      observation: 'ERROR: The assessment found no skill that can do this. Do not build it — tell the user what is missing.',
      status: 'error',
    };
  }
  const askFirst = askFirstReason(ctx.assessed);
  if (askFirst) return { observation: `ERROR: ${askFirst}`, status: 'error' };

  const holding = ctx.holdFlows ? holdingSave() : null;
  let heldRecipients: AgentFlowRecipient[] = [];
  let asked: FlowWriteConfirmRequest | undefined;
  const report = buildReporter(ctx, holding !== null);
  const outcome = await runFlowBuild({
    goal,
    deps: budgetedDeps(ctx),
    save: holding?.save ?? ctx.saveFlow,
    ...(ctx.providerUrl ? { providerUrl: ctx.providerUrl } : {}),
    ...(ctx.assessed ? { assessed: ctx.assessed } : {}),
    ...(ctx.recipients ? { recipients: ctx.recipients } : {}),
    ...(ctx.userWords ? { words: ctx.userWords() } : {}),
    askUser: false,
    ...(report ? { emit: report } : {}),
    confirm: async (flow, recipients) => {
      if (holding) {
        heldRecipients = recipients;
        return true;
      }
      if (!ctx.confirm) return checkFlowSave('build_flow');
      const stepTypes = flow.steps.map((step) => String(step.type));
      const runAt = oneTimeRunAt(flow);
      ctx.onStage?.('confirming');
      asked = {
        kind: 'flow', flowName: flow.name, stepTypes, sensitiveTypes: sensitiveTypesOf(stepTypes),
        ...(recipients.length > 0 ? { recipients } : {}),
        ...(runAt ? { runAt: localIsoMinute(runAt) } : {}),
      };
      return checkFlowSave('build_flow', asked, await ctx.confirm(asked));
    },
  });

  if (outcome.status === 'failed') {
    if (outcome.error === BUILD_DECLINED && asked && wentRedirected(asked)) {
      return { observation: REDIRECTED_CHANGE, status: 'error' };
    }
    if (outcome.error === BUILD_DECLINED) {
      return {
        observation: 'ERROR: The user declined to save this flow. Do not retry it — ask what they want changed, or finish.',
        status: 'error',
      };
    }
    return { observation: `ERROR: ${outcome.error}`, status: 'error' };
  }
  if (outcome.status === 'questions') {
    return { observation: `ERROR: ${outcome.questions.join(' ')}`, status: 'error' };
  }

  if (holding && ctx.holdFlows) {
    const { flow, report: { issues } } = outcome;
    const off = buildHoldReason(flow, issues, ctx.holdFlows) ?? (await fileStepsOutsideSandbox(flow.steps) ? 'sensitive' : undefined);
    sendLog(`🧩 [Agent] holding flow "${flow.name}" (${flow.steps.length} steps) for the user's answer in the chat`);
    return {
      observation: '',
      status: 'ok',
      deferred: {
        kind: 'flowSave',
        pending: { mode: 'build', flow, issues, ...(off ? { off } : {}) },
        recipients: heldRecipients,
        sensitiveTypes: sensitiveTypesOf(flow.steps.map((step) => String(step.type))),
      },
    };
  }

  const { flow: saved, state } = await switchOnOneTime(outcome.flow, outcome.report.issues, ctx);
  sendLog(`🧩 [Agent] built flow "${saved.name}" (${saved.steps.length} steps, ${saved.enabled ? 'on' : 'disabled'})`);
  ctx.recentFlows?.push({ id: saved.id, name: saved.name });
  return { observation: describeSavedFlow(saved, outcome.report.issues, state), status: 'ok' };
}

async function switchOnOneTime(
  flow: FlowDefinition,
  issues: readonly FlowBuildIssue[],
  ctx: BuiltinDeps,
): Promise<{ flow: FlowDefinition; state: SavedFlowState }> {
  const review = { flow, state: { how: 'review' } as SavedFlowState };
  if (!oneTimeRunAt(flow) || !ctx.enableFlow) return review;
  if (buildHoldReason(flow, issues, { owner: true }) || await fileStepsOutsideSandbox(flow.steps)) return review;
  if (oneTimeMomentPassed(flow)) return { flow, state: { how: 'off', why: 'passed' } };
  const enabled = await ctx.enableFlow(flow.id);
  return enabled?.enabled ? { flow: enabled, state: { how: 'on' } } : { flow, state: { how: 'off', why: 'settings' } };
}

export async function runBuiltinTool(
  tool: AgentBuiltinTool,
  config: Record<string, string>,
  ctx: BuiltinDeps,
  step = 0,
): Promise<BuiltinOutcome> {
  if (ctx.signal?.aborted) throw new FlowAbortError();
  if (tool === 'delegate') {
    const task = (config.task ?? '').trim();
    if (!task) return { observation: 'ERROR: "task" is required.', status: 'error' };
    if (!ctx.runSubagent) return { observation: 'ERROR: This run cannot hand off sub-tasks. Do the reading yourself.', status: 'error' };
    return ctx.runSubagent(task, step);
  }
  if (tool === 'draw_image') return runDrawImage(config, ctx);
  if (tool === 'image_search') return runImageSearch(config, ctx);
  if (tool === 'export_file') return runExportFile(config, ctx);
  if (tool === 'use_skill') {
    return ctx.skills ? runUseSkill(config, ctx.skills, ctx.signal) : { observation: 'ERROR: no skills are installed.', status: 'error' };
  }
  if (tool === 'movie_info') return runMovieInfo(config, movieInfoDeps(ctx.signal), ctx.signal);
  if (tool === 'price_search') return runPriceSearchTool(config, ctx.signal);
  if (tool === 'ai_usage') return runAiUsage(config, ctx);
  if (isLegalTool(tool)) return runLegalTool(tool, config, ctx.legal, ctx.signal, ctx.onWidget);
  if (tool === 'kb_search') {
    if (!ctx.knowledge?.length) return { observation: 'ERROR: no knowledge base is available to this run.', status: 'error' };
    return runKnowledgeSearch(config, {
      entries: ctx.knowledge,
      providerUrl: ctx.providerUrl,
      ...(ctx.asker ? { asker: ctx.asker } : {}),
      ...(ctx.signal ? { signal: ctx.signal } : {}),
      ...(ctx.onStage ? { onStage: ctx.onStage } : {}),
    });
  }
  if (tool === 'agoda_reviews') {
    return runAgodaReviews(config, { deps: budgetedDeps(ctx), providerUrl: ctx.providerUrl, ...(ctx.signal ? { signal: ctx.signal } : {}) });
  }
  if (tool === 'run_flow') {
    return runRunFlowTool(config, {
      recentFlows: ctx.recentFlows ?? [],
      ...(ctx.listFlows ? { listFlows: ctx.listFlows } : {}),
      ...(ctx.runFlow ? { runFlow: ctx.runFlow } : {}),
      ...(ctx.confirm ? { confirm: ctx.confirm } : {}),
      ...(ctx.holdFlows ? { hold: ctx.holdFlows } : {}),
    });
  }
  if (tool === 'edit_flow') {
    return runEditFlowTool(config, {
      deps: budgetedDeps(ctx),
      providerUrl: ctx.providerUrl,
      recentFlows: ctx.recentFlows ?? [],
      words: userWordsOf(config.change ?? '', ctx),
      ...(ctx.listFlows ? { listFlows: ctx.listFlows } : {}),
      ...(ctx.replaceFlow ? { replaceFlow: ctx.replaceFlow } : {}),
      ...(ctx.recipients ? { recipients: ctx.recipients } : {}),
      ...(ctx.confirm ? { confirm: ctx.confirm } : {}),
      ...(ctx.holdFlows ? { hold: ctx.holdFlows } : {}),
      ...(ctx.onStage ? { onStage: (label: AgentStageLabel) => ctx.onStage?.(label) } : {}),
    });
  }
  const goal = (config.goal ?? '').trim();
  if (!goal) return { observation: 'ERROR: "goal" is required.', status: 'error' };
  return tool === 'assess_flow' ? runAssess(goal, ctx) : runBuild(goal, ctx);
}
