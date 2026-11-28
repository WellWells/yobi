import type {
  AgentFlowRecipient, AgentStageLabel, FlowAssessment, FlowBuildEvent, FlowBuildIssue, FlowBuildPhase,
  FlowDefinition,FlowExecutionResult, TriggerType,
} from '../../../shared/types';
import { describeRecipientSetup, withRecipientQuestion } from '../../../shared/botRecipientQuestion';
import type { RecipientDirectory } from '../../../shared/botRecipients';
import { lazyRecipients, recipientWording } from '../botRecipientDirectory';
import { assessFlowSupport } from '../flowGenerator';
import { BUILD_DECLINED, runFlowBuild } from '../flowBuild';
import type { FlowRef } from '../flowEdit';
import { FlowAbortError } from '../runtime';
import { sendLog } from '../../helpers';
import type { FlowExecutorDeps } from '../types';
import { buildHoldReason, describeSavedFlow, holdingSave, oneTimeMomentPassed, sensitiveTypesOf } from './agentFlowShared';
import type { SavedFlowState } from './agentFlowShared';
import { localIsoMinute, oneTimeRunAt } from '../../../shared/flowRunAt';
import type { FlowHold, FlowSaveRequest, FlowWriteConfirmRequest } from './agentFlowShared';
import { runEditFlowTool } from './agentFlowEdit';
import { RUN_FLOW_LINE, runRunFlowTool } from './agentFlowRun';
import { DRAW_IMAGE_BRIEF, DRAW_IMAGE_LINE, runDrawImage } from './agentDrawImage';
import type { DrawImage } from './agentDrawImage';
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
import type { KnowledgeScopeEntry } from './agentKnowledge';
import type { SearchAsker } from '../../search/types';

export type { FlowSaveRequest, FlowWriteConfirmRequest } from './agentFlowShared';

export const AGENT_BUILTIN_TOOLS = ['assess_flow', 'build_flow', 'edit_flow', 'run_flow', 'delegate', 'draw_image', 'agoda_reviews', 'export_file', 'use_skill', 'movie_info', 'price_search', 'ai_usage', 'kb_search'] as const;

export type AgentBuiltinTool = typeof AGENT_BUILTIN_TOOLS[number];

const BUILTIN_SET = new Set<string>(AGENT_BUILTIN_TOOLS);

export function isBuiltinTool(name: string): name is AgentBuiltinTool {
  return BUILTIN_SET.has(name);
}

export interface BuiltinDeps extends AiUsageContext {
  deps: FlowExecutorDeps;
  providerUrl: string;
  saveFlow?: (flow: FlowDefinition) => Promise<FlowDefinition>;
  /** Saves a changed flow over the one with the same id. Absent means this run cannot edit flows. */
  replaceFlow?: (flow: FlowDefinition) => Promise<FlowDefinition>;
  listFlows?: () => readonly FlowDefinition[];
  /** The flows this conversation made or changed, oldest first. `edit_flow` with no name means the last one. */
  recentFlows?: FlowRef[];
  /** The user's own words in this run — the goal and their answers — read for "send it to me". */
  userWords?: () => string;
  /** The paired chats; read live when omitted. */
  recipients?: RecipientDirectory;
  confirm?: (request: FlowWriteConfirmRequest) => Promise<boolean>;
  /**
   * A bot admin's run: `build_flow` / `edit_flow` hold the finished flow and hand it back as
   * `deferred` instead of saving it; the engine pauses on it and saves it once the answer approves.
   */
  holdFlows?: FlowHold;
  /** Runs a saved flow once, as Run in the editor does (`run_flow`). Absent = this run cannot run flows. */
  runFlow?: (flowId: string) => Promise<FlowExecutionResult>;
  /** Switches on a flow saved from an approved chat question; null when it is gone. */
  enableFlow?: (flowId: string) => Promise<FlowDefinition | null>;
  /**
   * The whole assessment, not a digest of it: `build_flow` reuses the skills and trigger to skip
   * a second assessment, and the gate below needs the questions it raised.
   */
  assessed: FlowAssessment | null;
  remainingMs?: () => number;
  signal?: AbortSignal;
  /** Puts the build's phase on the trace row the way `research` puts its own sub-stages there. */
  onStage?: (label: AgentStageLabel, detail?: string) => void;
  /** The same event stream the Flow Builder panel renders, keyed by the run id. */
  onBuild?: (event: FlowBuildEvent) => void;
  /**
   * Runs a read-only helper agent on a self-contained task. Injected by the engine rather than
   * imported, because the helper IS the engine and importing it here would be a cycle. `step` is
   * the call's own trace row: helpers in one batch run side by side and each reports on its own.
   */
  runSubtask?: (task: string, step: number) => Promise<BuiltinOutcome>;
  /** Draws on a web page and keeps the pictures for the answer. Absent = this run cannot draw. */
  drawImage?: DrawImage;
  /** Drawings made so far; `draw_image` counts them. */
  drawCalls?: number;
  /** Renders an answer as a file and keeps it for the answer. Absent = this run cannot send files. */
  exportFile?: ExportFile;
  /** Files made so far; `export_file` counts them. */
  exportCalls?: number;
  /** The Office connector's handle in this run; `export_file` points Word/Excel/PowerPoint at it. */
  officeServer?: string;
  /** The run's installed skills and which it has loaded. Absent = no skills are installed. */
  skills?: SkillRunState;
  /** The knowledge bases this run may search (`kb_search`). Absent = none. */
  knowledge?: readonly KnowledgeScopeEntry[];
  /** The user a `kb_search` answers, as research's asker: their words are searched too. */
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

/**
 * Framed as the rung above `research`, not as an overflow valve. It still costs a whole helper
 * loop, so a sub-question one `research` call answers must not come here. It invites one helper
 * per independent multi-step part, all sent in one batch, in a line short enough for the catalog
 * budget.
 */
const DELEGATE_LINE = '- "delegate": Hand a READ-ONLY part that needs SEVERAL steps of its own (find, then read pages or messages) to a helper with a fresh context: one per independent part, sent together in "call_tools"; not for what one call answers. It never changes anything or asks the user. config keys: "task" (self-contained: what to find and what to report back, since it cannot see this conversation; REQUIRED) → returns: the helper\'s written findings.';

/*
 * Keep these lines budget-neutral: the catalog is the largest fixed deduction from Gemini's cap,
 * and the MCP catalog gets what is left.
 */
const FLOW_TOOL_LINES = [
  '- "assess_flow": Can Yobi AUTOMATE this as a saved flow, and how? Read-only. config keys: "goal" (what to automate, user\'s words; REQUIRED) → returns: verdict, outline, gaps, questions.',
  '- "build_flow": SAVE a new flow, OFF for review; ONE-TIME ones (anything LATER) go ON when approved, never wait. Call "assess_flow" first; ask what it lacks. config keys: "goal" (request + replies; REQUIRED) → returns: name, steps, checks.',
  // `run_flow` rides on this line (same "flow" key): a line of its own did not fit Gemini's budget.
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
): string {
  return [
    ...(includeFlows ? FLOW_TOOL_LINES : []),
    ...(includeDelegate ? [DELEGATE_LINE] : []),
    ...(includePictures ? [DRAW_IMAGE_BRIEF] : []),
    ...(includeHotelReviews ? [AGODA_REVIEWS_BRIEF] : []),
    ...(includeDocuments ? [EXPORT_FILE_BRIEF] : []),
    ...(includeSkills ? [USE_SKILL_LINE] : []),
    ...(knowledge.length > 0 ? [knowledgeBrief(knowledge)] : []),
  ].join('\n');
}

/** A builtin's full entry, what `tool_help` returns for it. */
export function builtinToolEntry(tool: AgentBuiltinTool): string {
  if (tool === 'draw_image') return DRAW_IMAGE_LINE;
  if (tool === 'agoda_reviews') return AGODA_REVIEWS_LINE;
  if (tool === 'export_file') return EXPORT_FILE_LINE;
  if (tool === 'delegate') return DELEGATE_LINE;
  if (tool === 'use_skill') return USE_SKILL_LINE;
  if (tool === 'run_flow') return RUN_FLOW_LINE;
  if (tool === 'movie_info') return MOVIE_INFO_LINE;
  if (tool === 'price_search') return PRICE_SEARCH_LINE;
  if (tool === 'ai_usage') return AI_USAGE_LINE;
  if (tool === 'kb_search') return KB_SEARCH_LINE;
  return FLOW_TOOL_LINES.find((line) => line.startsWith(`- "${tool}"`)) ?? '';
}

export function builtinRequiredFields(tool: AgentBuiltinTool): string[] {
  if (tool === 'delegate') return ['task'];
  if (tool === 'edit_flow') return ['change'];
  if (tool === 'draw_image') return ['prompt'];
  if (tool === 'agoda_reviews') return ['url'];
  if (tool === 'export_file') return ['format'];
  if (tool === 'use_skill') return ['skill'];
  if (tool === 'movie_info') return ['title'];
  if (tool === 'price_search') return ['query'];
  return tool === 'assess_flow' || tool === 'build_flow' ? ['goal'] : [];
}

/** Every key a builtin reads — the required ones plus the optional, which the validator would otherwise drop. */
export function builtinConfigKeys(tool: AgentBuiltinTool): string[] {
  if (tool === 'draw_image') return ['prompt', 'provider'];
  if (tool === 'agoda_reviews') return ['url', 'question'];
  if (tool === 'export_file') return ['format', 'content', 'title', 'file', 'crop', 'width', 'track', 'burn'];
  if (tool === 'use_skill') return ['skill', 'file', 'page', 'run', 'args', 'stdin'];
  if (tool === 'run_flow') return ['flow'];
  if (tool === 'movie_info') return ['title', 'year', 'id'];
  if (tool === 'price_search') return ['query', 'exclude', 'minPrice', 'maxPrice', 'sort', 'limit', 'stores'];
  if (tool === 'kb_search') return ['query', 'base', 'files'];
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

/**
 * `setup` is what the app already has for the steps that need it. Without it the model assumes a
 * bot needs a token and a chat ID and asks the user for both, though Yobi already paired one.
 */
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
    // Stated as an instruction, not a list, because the observation is read by the model and the
    // next thing it does decides whether the user is asked or a value is invented for them.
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

/**
 * Mirrors each build event onto the agent's trace row and the shared build channel. A held build
 * has saved nothing yet, so its `done` is not broadcast: the flow exists only once it is approved.
 */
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
  /** Nothing was saved: the finished flow waits for the user's answer in the chat (`holdFlows`). */
  deferred?: FlowSaveRequest;
  /** The pages the observation's linked markers cite, for the run's citation pool. */
  sources?: ResearchSource[];
}

/**
 * Whose words decide who a bot step sends to: the user's, in this run — their request and their
 * answers. Not the model's "goal" or "change": a name the model wrote there would otherwise count
 * as the user having chosen, and slip a flow past the question that asks them.
 */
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

/**
 * Why a build must not start yet, or null.
 *
 * The assessment has already said which values it would have to invent. Letting the model decide
 * whether that matters is the decision that produces a daily flow mailing a report to nobody, so
 * the program makes it: no build until the questions have been put to the user. A resumed run
 * arrives with no assessment in hand, which is correct — it resumed because they answered.
 */
export function askFirstReason(assessed: FlowAssessment | null): string | null {
  if (!assessed || assessed.questions.length === 0) return null;
  const list = assessed.questions.map((question, index) => `${index + 1}. ${question}`).join(' ');
  return `The assessment could not work out: ${list} Ask the user with "${'ask_user'}" and wait for their answer. Do not build with a value you chose for them.`;
}

async function runBuild(goal: string, ctx: BuiltinDeps): Promise<BuiltinOutcome> {
  if (!ctx.saveFlow) {
    return { observation: 'ERROR: This run cannot save flows. Tell the user what the flow would do instead.', status: 'error' };
  }
  // No assessment yet means `build_flow` was the opening move. Pay for one now rather than build
  // blind: it is also what puts the ask gate below in reach.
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
  const report = buildReporter(ctx, holding !== null);
  const outcome = await runFlowBuild({
    goal,
    deps: budgetedDeps(ctx),
    save: holding?.save ?? ctx.saveFlow,
    ...(ctx.providerUrl ? { providerUrl: ctx.providerUrl } : {}),
    ...(ctx.assessed ? { assessed: ctx.assessed } : {}),
    ...(ctx.recipients ? { recipients: ctx.recipients } : {}),
    ...(ctx.userWords ? { words: ctx.userWords() } : {}),
    // The agent asks with `ask_user`; the gate above is what makes sure it did.
    askUser: false,
    ...(report ? { emit: report } : {}),
    confirm: async (flow, recipients) => {
      // Held, not confirmed: the question in the chat is the confirmation, asked after the run pauses.
      if (holding) {
        heldRecipients = recipients;
        return true;
      }
      if (!ctx.confirm) return false;
      const stepTypes = flow.steps.map((step) => String(step.type));
      const runAt = oneTimeRunAt(flow);
      ctx.onStage?.('confirming');
      return ctx.confirm({
        kind: 'flow', flowName: flow.name, stepTypes, sensitiveTypes: sensitiveTypesOf(stepTypes),
        ...(recipients.length > 0 ? { recipients } : {}),
        ...(runAt ? { runAt: localIsoMinute(runAt) } : {}),
      });
    },
  });

  if (outcome.status === 'failed') {
    if (outcome.error === BUILD_DECLINED) {
      return {
        observation: 'ERROR: The user declined to save this flow. Do not retry it — ask what they want changed, or finish.',
        status: 'error',
      };
    }
    return { observation: `ERROR: ${outcome.error}`, status: 'error' };
  }
  if (outcome.status === 'questions') {
    // Unreachable with `askUser: false`, and handled rather than cast away so that flipping that
    // flag later cannot silently turn a question into a success.
    return { observation: `ERROR: ${outcome.questions.join(' ')}`, status: 'error' };
  }

  if (holding && ctx.holdFlows) {
    const { flow, report: { issues } } = outcome;
    const off = buildHoldReason(flow, issues, ctx.holdFlows);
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
  // What a later "change it" in this conversation refers to.
  ctx.recentFlows?.push({ id: saved.id, name: saved.name });
  return { observation: describeSavedFlow(saved, outcome.report.issues, state), status: 'ok' };
}

/**
 * A one-time flow ("send it tomorrow at 8") is useless saved off for review: by the time the user
 * finds it in the list, the moment may be gone. The dialog showed when it runs, so its approval
 * switches it on — unless it has a step that acts on the computer or something still to fill in
 * (the same holds as a bot admin's approval), or the moment passed while the dialog was open.
 */
async function switchOnOneTime(
  flow: FlowDefinition,
  issues: readonly FlowBuildIssue[],
  ctx: BuiltinDeps,
): Promise<{ flow: FlowDefinition; state: SavedFlowState }> {
  const review = { flow, state: { how: 'review' } as SavedFlowState };
  if (!oneTimeRunAt(flow) || !ctx.enableFlow) return review;
  if (buildHoldReason(flow, issues, { owner: true })) return review;
  if (oneTimeMomentPassed(flow)) return { flow, state: { how: 'off', why: 'passed' } };
  // Read back rather than assumed: a flow missing a required setting stays off.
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
    if (!ctx.runSubtask) return { observation: 'ERROR: This run cannot hand off sub-tasks. Do the reading yourself.', status: 'error' };
    return ctx.runSubtask(task, step);
  }
  // The context itself, so the drawing count carries from one call to the next.
  if (tool === 'draw_image') return runDrawImage(config, ctx);
  if (tool === 'export_file') return runExportFile(config, ctx);
  if (tool === 'use_skill') {
    return ctx.skills ? runUseSkill(config, ctx.skills, ctx.signal) : { observation: 'ERROR: no skills are installed.', status: 'error' };
  }
  if (tool === 'movie_info') return runMovieInfo(config, movieInfoDeps(), ctx.signal);
  if (tool === 'price_search') return runPriceSearchTool(config, ctx.signal);
  if (tool === 'ai_usage') return runAiUsage(config, ctx);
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
