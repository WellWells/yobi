import { clipboard } from 'electron';
import type { FlowButton, FlowDefinition, FlowExecutionResult, FlowStepStatus, SkillInstance } from '../../shared/types';
import { isBuiltinFlowId } from '../../shared/builtinFlows';
import { parseFlowButtons, withButtonImages } from '../../shared/ytdl';
import type { FlowStepOutcome } from '../../shared/flowMetrics';
import { METRIC_SILENT_STEP_TYPES } from '../../shared/flowMetrics';
import { flowBotCommand as botCommandOf } from '../../shared/flowBotCommand';
import { hideClipboardText } from '../clipboardPrivacy';
import { readsClipboard } from '../../shared/flowAtComputer';
import { sendLog } from '../helpers';
import { getLangCache, t } from '../i18n';
import { measureTokens } from '../tokenMeter';
import { recordFlowStep, recordFlowTokens } from '../flowMeter';
import { flowTraceName } from '../../shared/flowTrace';
import type { FlowExecutorDeps, LogCallback } from './types';
import { isFileOutputStep, recordProducedFile } from './interpolation';
import {
  BreakLoopSignal,
  ContinueLoopSignal,
  StopFlowSignal,
  emitDone,
  emitLog,
  emitProgress,
  emitSkipNote,
  findBlockEndIndex,
  resolveStepTimeoutMs,
  withStepTimeout,
} from './runtime';
import { executeSkill } from './skills';
import { liveProgress } from './liveProgress';
import { CAPTION_BUDGET_KEY, captionBudgetFor } from './captionBudget';
import { navigatePageBlank } from './skills/browserPages';
import { FlowUserError, describeStepError, isPartlyDelivered, localizeStepError, markPartlyDelivered } from './userError';
import { getProviderLabel } from '../providers';
import { PERPLEXITY_CLOUDFLARE_ERROR_NAME } from '../providers/perplexity';
import { FLOW_VAR_PREFIX } from '../../shared/flowVariables';
import { checkBlockStructure, describeBlockIssue } from '../../shared/flowBlockStructure';
import { FAIL_SOFT_SKILLS } from '../../shared/flowFailSoft';
import { currentSeenLedger, loopItemLink, runWithSeenLedger, SeenLedger, type SeenOutcome } from './seenLedger';
import { runWithScratchCheckpoints } from './checkpoint';
import { SCRATCH_RUN_KEY, RunContext, outputsOf, sealedCopy } from './runContext';
import { resolveStepConfig } from './stepConfig';
import { titleHintFor, LLM_EXPORT_FIELDS, resultTextFor, NON_RESULT_STEP_TYPES, stepReadOf, unwrapStepOutput, clearStepOutputFields } from './stepOutput';

export { INTERACTIVE_RUN_KEY, SIGNED_IN_RUN_KEY, SIGNED_IN_SITES_RUN_KEY, BOT_RUN_KEY, PUBLIC_WEB_RUN_KEY, SCRATCH_RUN_KEY } from './runContext';
export { resolveStepConfig } from './stepConfig';
export { titleHintFor, unwrapStepOutput } from './stepOutput';

const TELLING_STEPS: ReadonlySet<string> = new Set(['bot', 'line_send', 'email_send', 'notify']);

interface RunProgress {
  completed: number;
  stopped: boolean;
  aborted: boolean;
  softFailures: number;
  softFailureError?: string;
  retries: number;
  stoppedAfterDelivery?: boolean;
  told?: boolean;
  pass?: LoopPass;
  error?: string;
  displayError?: string;
  failedStep?: SkillInstance;
  finalOutput?: string;
  displayText?: string;
  lastLlmProvider?: string;
  titleHint?: string;
  buttons?: FlowButton[];
  resultButtons?: FlowButton[];
  savedFiles?: string[];
  chatMedia?: string[];
  offersMp3?: boolean;
  postCard?: string;
  needsDownloadTools?: boolean;
  toAgent?: string;
}

interface LoopPass {
  retriesBefore: number;
  told: boolean;
  failedKeys: Set<string>;
}

function noteTold(progress: RunProgress, step: SkillInstance): void {
  progress.told = true;
  if (progress.pass) progress.pass.told = true;
  makeUpFor(progress, step);
}

function makeUpFor(progress: RunProgress, step: SkillInstance): void {
  const { pass } = progress;
  if (!pass) return;
  const text = Object.values(step.config).join('\n');
  const missesAnswer = [...pass.failedKeys].some((key) => text.includes(`{{${key}}}`) || text.includes(`{{${key}.text}}`));
  if (!missesAnswer) progress.retries = pass.retriesBefore;
}

function followsMessage(progress: RunProgress, step: SkillInstance): boolean {
  return TELLING_STEPS.has(step.type) && progress.pass?.told === true;
}

function noteStep(
  flowId: string,
  step: SkillInstance,
  outcome: FlowStepOutcome,
  startedAt: number,
  error?: string,
): void {
  if (outcome === 'ok' && METRIC_SILENT_STEP_TYPES.has(step.type)) return;
  recordFlowStep({
    flowId,
    stepId: step.id,
    type: step.type,
    outcome,
    durationMs: Date.now() - startedAt,
    error,
  });
}

function flowTrace(flow: FlowDefinition): string {
  return flowTraceName(flow.name);
}

export function flowBotCommand(flow: FlowDefinition): string {
  return botCommandOf([flow.trigger, ...(flow.extraTriggers ?? [])]);
}

async function runStep(
  step: SkillInstance,
  resolvedConfig: Record<string, string>,
  deps: FlowExecutorDeps,
  signal?: AbortSignal,
): Promise<string> {
  const stepTimeoutMs = resolveStepTimeoutMs(step.type, deps, resolvedConfig);
  if (step.type === 'llm' || step.type === 'rss') {
    return executeSkill(step.type, step.id, resolvedConfig, deps, stepTimeoutMs, signal);
  }
  const stepController = new AbortController();
  const stopStep = (): void => stepController.abort();
  if (signal?.aborted) stopStep();
  else signal?.addEventListener('abort', stopStep, { once: true });
  const onStepTimeout = (): void => {
    stopStep();
    if (step.type === 'browser_js') navigatePageBlank((resolvedConfig.page ?? '').trim());
  };
  try {
    return await withStepTimeout(
      executeSkill(step.type, step.id, resolvedConfig, deps, stepTimeoutMs, stepController.signal),
      stepTimeoutMs,
      step.type,
      onStepTimeout,
      signal,
    );
  } finally {
    signal?.removeEventListener('abort', stopStep);
  }
}

function settleLoopBody(
  flow: FlowDefinition,
  loopIndex: number,
  bodyEnd: number,
  lastStatus: ReadonlyMap<string, FlowStepStatus>,
  onLog: LogCallback | undefined,
): void {
  for (let j = loopIndex + 1; j < bodyEnd; j++) {
    const { id } = flow.steps[j];
    const status = lastStatus.get(id);
    if (status === 'running') emitLog(onLog, flow.id, id, j, 'completed');
    else if (status === undefined) emitLog(onLog, flow.id, id, j, 'skipped');
  }
}

function listSources(flow: FlowDefinition, loop: SkillInstance): Set<string> {
  const names = new Set([...(loop.config.input ?? '').matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)].map(([, name]) => name));
  return new Set(flow.steps
    .filter(({ id, outputKey }) => names.has(`${id}.output`)
      || (outputKey && [...names].some((name) => name === outputKey || name.startsWith(`${outputKey}.`))))
    .map(({ id }) => id));
}

async function expandLoop(
  flow: FlowDefinition,
  loopIndex: number,
  rangeEnd: number,
  step: SkillInstance,
  output: string,
  context: Map<string, string>,
  deps: FlowExecutorDeps,
  onLog: LogCallback | undefined,
  progress: RunProgress,
  depth: number,
  trace: string,
  signal?: AbortSignal,
): Promise<number> {
  const loopVar = (step.config.loopVar ?? 'item').trim() || 'item';
  const limitIterations = step.config.limitIterations !== 'false';
  const limit = parseInt(step.config.maxIterations ?? '5', 10) || 5;
  const sources = listSources(flow, step);
  let items: any[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(output);
  } catch {
    if (/^[[{]/.test(output.trim())) {
      throw new FlowUserError('flow.error.loopBrokenList', {}, 'The loop was given a list that is cut off or not valid JSON');
    }
  }
  if (Array.isArray(parsed)) {
    items = parsed;
  } else if (typeof parsed === 'object' && parsed !== null) {
    throw new FlowUserError('flow.error.loopNotList', {}, 'The loop was given one JSON object, not a list');
  }

  if (limitIterations && limit > 0) {
    items = items.slice(0, limit);
  }

  const bodyEnd = Math.min(findBlockEndIndex(flow.steps, loopIndex), rangeEnd);
  const nested = depth > 0;
  const lastStatus = new Map<string, FlowStepStatus>();
  const bodyLog: LogCallback | undefined = nested
    ? onLog
    : (log) => {
      lastStatus.set(log.stepId, log.status);
      onLog?.(log);
    };

  if (items.length > 0) {
    sendLog(`🔄 [${trace}] Looping ${items.length} items${nested ? ' (nested)' : ''} as "{{${loopVar}}}"`);
    for (let j = 0; j < items.length; j++) {
      const item = items[j];
      const iterationTrace = `${trace} ▸ ${j + 1}/${items.length}`;
      const loopContext = sealedCopy(context);
      if (typeof item === 'object' && item !== null) {
        for (const [k, v] of Object.entries(item)) {
          const valStr = typeof v === 'object' ? JSON.stringify(v) : String(v);
          if (step.outputKey) {
            loopContext.set(`${step.outputKey}.${k}`, valStr);
          }
          loopContext.set(`${loopVar}.${k}`, valStr);
        }
        const itemStr = JSON.stringify(item);
        if (step.outputKey) {
          loopContext.set(step.outputKey, itemStr);
        }
        loopContext.set(loopVar, itemStr);
      } else {
        const valStr = String(item);
        if (step.outputKey) {
          loopContext.set(step.outputKey, valStr);
        }
        loopContext.set(loopVar, valStr);
      }
      const link = loopItemLink(item);
      const retriesBefore = progress.retries;
      const ledger = currentSeenLedger();
      const newsBefore = ledger?.mark() ?? 0;
      const outerPass = progress.pass;
      const pass: LoopPass = { retriesBefore, told: false, failedKeys: new Set() };
      progress.pass = pass;
      const settle = async (outcome: 'ack' | 'failed'): Promise<void> => {
        try {
          await ledger?.settlePass(newsBefore, pass.told ? 'ack' : outcome);
          if (link) await ledger?.settleItem(link, outcome, sources);
        } catch (err: unknown) {
          sendLog(`⚠️ [${iterationTrace}] Could not record ${link || 'the item'} as ${outcome}: ${err instanceof Error ? err.message : String(err)}`);
        }
      };
      try {
        await runRange(flow, loopIndex + 1, bodyEnd, loopContext, deps, bodyLog, progress, depth + 1, iterationTrace, signal);
      } catch (err) {
        if (err instanceof BreakLoopSignal || err instanceof ContinueLoopSignal) {
          await settle(progress.retries > retriesBefore ? 'failed' : 'ack');
          if (err instanceof BreakLoopSignal) break;
          continue;
        }
        await settle(isPartlyDelivered(err) && progress.retries === retriesBefore ? 'ack' : 'failed');
        throw err;
      } finally {
        if (outerPass) outerPass.retriesBefore += progress.retries - retriesBefore;
        progress.pass = outerPass;
      }
      if (progress.aborted) {
        if (progress.stoppedAfterDelivery) await settle(progress.retries === retriesBefore ? 'ack' : 'failed');
        break;
      }
      await settle(progress.error || progress.retries > retriesBefore ? 'failed' : 'ack');
    }
    if (!nested) {
      settleLoopBody(flow, loopIndex, bodyEnd, lastStatus, onLog);
      if (!progress.aborted) progress.completed += Math.max(0, bodyEnd - loopIndex - 1);
    }
    sendLog(`🔄 [${trace}] Loop complete (${items.length} items)`);
  } else {
    for (let j = loopIndex + 1; j < bodyEnd; j++) {
      emitLog(onLog, flow.id, flow.steps[j].id, j, 'skipped');
      if (depth === 0) progress.completed++;
    }
    sendLog(`🔄 [${trace}] No items to loop — skipped ${Math.max(0, bodyEnd - loopIndex - 1)} body step(s)`);
  }

  return bodyEnd - 1;
}

function markAbortedFromHere(
  flow: FlowDefinition,
  fromIndex: number,
  depth: number,
  onLog: LogCallback | undefined,
  progress: RunProgress,
): void {
  if (depth === 0) {
    for (let j = fromIndex; j < flow.steps.length; j++) {
      emitLog(onLog, flow.id, flow.steps[j].id, j, 'skipped');
    }
    sendLog(`⏹️ [${flowTrace(flow)}] Aborted by user (${progress.completed}/${flow.steps.length} steps)`);
  }
  progress.aborted = true;
}

async function runRange(
  flow: FlowDefinition,
  startIndex: number,
  endIndex: number,
  context: Map<string, string>,
  deps: FlowExecutorDeps,
  onLog: LogCallback | undefined,
  progress: RunProgress,
  depth: number,
  trace: string,
  signal?: AbortSignal,
): Promise<void> {
  for (let i = startIndex; i < endIndex; i++) {
    if (signal?.aborted) {
      markAbortedFromHere(flow, i, depth, onLog, progress);
      return;
    }
    const step = flow.steps[i];
    const stepLabel = `Step ${i + 1}/${flow.steps.length} [${step.type}] ${step.label}`;
    emitLog(onLog, flow.id, step.id, i, 'running');
    if (depth === 0) {
      sendLog(`⏳ [${trace}] ${stepLabel}`);
    }

    const startedAt = Date.now();
    const additionalFields: Record<string, string> = {};
    let maybeDelivered = false;
    clearStepOutputFields(step, context);
    try {
      const resolvedConfig = await resolveStepConfig(step, context, flow.id, flowBotCommand(flow), flow.variables);
      if (step.type === 'llm') {
        const budget = captionBudgetFor(flow.steps, i, context);
        if (budget > 0) resolvedConfig[CAPTION_BUDGET_KEY] = String(budget);
      }
      let displayText: string | undefined;
      const live = isBuiltinFlowId(flow.id) ? undefined : liveProgress(deps, (now) => emitProgress(onLog, flow.id, step.id, i, now));
      const stepDeps: FlowExecutorDeps = {
        ...deps,
        ...live?.hooks,
        onDisplayText: (text) => { displayText = text; },
        onStepOutput: (fields) => { Object.assign(additionalFields, fields); },
        onMaybeDelivered: (maybe) => { maybeDelivered = maybe; },
      };
      const rawOutput = await runStep(step, resolvedConfig, stepDeps, signal).finally(live?.stop);
      const { output, subVars } = unwrapStepOutput(step.type, rawOutput);
      if (step.type === 'youtube' && subVars.unread === '1' && progress.pass) {
        progress.retries++;
        if (step.outputKey) progress.pass.failedKeys.add(step.outputKey);
      }
      if (step.type === 'clipboard' && resolvedConfig.action !== 'write') hideClipboardText(output);
      Object.assign(subVars, additionalFields);

      if (step.outputKey) {
        context.set(step.outputKey, output);
        for (const [subKey, subVal] of Object.entries(subVars)) {
          context.set(`${step.outputKey}.${subKey}`, subVal);
        }
      }
      context.set(`${step.id}.output`, output);
      if (isFileOutputStep(step.type, resolvedConfig) && output) {
        if (step.type === 'llm') {
          for (const format of LLM_EXPORT_FIELDS) {
            if (additionalFields[format]) recordProducedFile(context, additionalFields[format]);
          }
        }
        context.set('file', output);
        recordProducedFile(context, output);
      }
      if (step.type === 'sticker_store' && subVars.menuImages) recordProducedFile(context, subVars.menuImages);
      const resultText = resultTextFor(step.type, output, subVars);
      if (resultText && step.outputKey && !NON_RESULT_STEP_TYPES.has(step.type)) {
        progress.finalOutput = resultText;
        progress.displayText = displayText;
        const offered = withButtonImages(parseFlowButtons(subVars.buttons ?? ''), subVars.buttonImages);
        progress.resultButtons = offered.length > 0 ? offered : undefined;
        const shown = (subVars.chatMedia ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
        progress.chatMedia = shown.length > 0 ? shown : undefined;
        progress.offersMp3 = step.type === 'x_media' && Boolean(subVars.mp3);
        progress.postCard = subVars.card?.trim() || undefined;
        progress.needsDownloadTools = step.type === 'youtube_info' && subVars.toolsMissing === '1';
      }
      if ((step.type === 'youtube_download' || step.type === 'x_media' || step.type === 'sticker_store') && subVars.savedLocally === '1' && output) {
        progress.savedFiles = [...(progress.savedFiles ?? []), ...output.split('\n').filter(Boolean)];
      }
      if (step.type === 'bot') {
        const buttons = parseFlowButtons(resolvedConfig.buttons ?? '');
        if (buttons.length > 0) progress.buttons = buttons;
      }
      if (depth === 0) {
        const titleHint = titleHintFor(step.type, subVars);
        if (titleHint) progress.titleHint = titleHint;
      }
      if (step.type === 'llm' && output) {
        progress.lastLlmProvider = getProviderLabel((resolvedConfig.provider ?? '').trim() || deps.getTargetUrl());
      }
      if (FAIL_SOFT_SKILLS.has(step.type) && step.config.emitFailFlag === 'true' && step.outputKey) {
        context.set(`${step.outputKey}.isFailed`, '0');
        if (step.type === 'bot') context.set(`${step.outputKey}.isPartial`, '0');
      }

      emitDone(onLog, flow.id, step.id, i, output, stepReadOf(step.type, output, subVars));
      if (depth === 0) progress.completed++;
      if (TELLING_STEPS.has(step.type)) noteTold(progress, step);
      sendLog(`✅ [${trace}] ${stepLabel} — ${output.length} chars`);
      noteStep(flow.id, step, 'ok', startedAt);

      if (subVars.toAgent && isBuiltinFlowId(flow.id)) {
        for (let j = i + 1; j < flow.steps.length; j++) emitLog(onLog, flow.id, flow.steps[j].id, j, 'skipped');
        sendLog(`🤝 [${trace}] ${stepLabel} has no answer — handing the request to the agent`);
        progress.toAgent = subVars.toAgent;
        progress.stopped = true;
        return;
      }

      if (step.type === 'loop' && i + 1 < endIndex) {
        i = await expandLoop(flow, i, endIndex, step, output, context, deps, onLog, progress, depth, trace, signal);
      }

      if (step.type === 'if') {
        const conditionMet = output === 'true';
        const bodyEnd = Math.min(findBlockEndIndex(flow.steps, i), endIndex);
        if (!conditionMet) {
          for (let j = i + 1; j < bodyEnd; j++) {
            emitLog(onLog, flow.id, flow.steps[j].id, j, 'skipped');
            if (depth === 0) progress.completed++;
          }
          sendLog(`↪️ [${trace}] If condition false — skipped ${Math.max(0, bodyEnd - i - 1)} step(s)`);
          i = bodyEnd - 1;
        }
      }
    } catch (err) {
      if (err instanceof StopFlowSignal) {
        emitSkipNote(onLog, flow.id, step.id, i, depth === 0 ? 'stopped' : 'stoppedItem');
        sendLog(depth === 0
          ? `⏹️ [${trace}] ${stepLabel} stopped this run: ${err.message}`
          : `↪️ [${trace}] ${stepLabel} skipped this item: ${err.message}`);
        const skipUntil = depth === 0 ? flow.steps.length : endIndex;
        for (let j = i + 1; j < skipUntil; j++) {
          emitLog(onLog, flow.id, flow.steps[j].id, j, 'skipped');
        }
        if (depth === 0) {
          sendLog(`⏹️ [${trace}] Stopped early (${progress.completed}/${flow.steps.length} steps)`);
          progress.stopped = true;
          return;
        }
        break;
      }

      if (err instanceof BreakLoopSignal || err instanceof ContinueLoopSignal) {
        const kind = err instanceof BreakLoopSignal ? 'break' : 'continue';
        if (depth === 0) {
          emitSkipNote(onLog, flow.id, step.id, i, 'notInLoop');
          sendLog(`⚠️ [${trace}] "${kind}" ignored — not inside a loop`);
          continue;
        }
        sendLog(kind === 'break'
          ? `↪️ [${trace}] break — leaving the loop`
          : `↪️ [${trace}] continue — skipping to the next item`);
        emitSkipNote(onLog, flow.id, step.id, i, kind);
        for (let j = i + 1; j < endIndex; j++) {
          emitLog(onLog, flow.id, flow.steps[j].id, j, 'skipped');
        }
        throw err;
      }

      if (signal?.aborted) {
        if (maybeDelivered) progress.stoppedAfterDelivery = true;
        emitSkipNote(onLog, flow.id, step.id, i, 'aborted');
        markAbortedFromHere(flow, i + 1, depth, onLog, progress);
        return;
      }
      const reachedSome = maybeDelivered || isPartlyDelivered(err);
      if (err instanceof Error && !isPartlyDelivered(err) && (maybeDelivered || followsMessage(progress, step))) markPartlyDelivered(err);

      const isVerificationChallenge =
        err instanceof Error && err.name === PERPLEXITY_CLOUDFLARE_ERROR_NAME;

      if (FAIL_SOFT_SKILLS.has(step.type) && step.config.emitFailFlag === 'true' && !isVerificationChallenge) {
        const msg = err instanceof Error ? err.message : String(err);
        if (step.outputKey) {
          context.set(step.outputKey, '');
          context.set(`${step.outputKey}.isFailed`, '1');
          for (const field of Object.keys(additionalFields)) context.set(`${step.outputKey}.${field}`, '');
          if (step.type === 'bot') context.set(`${step.outputKey}.isPartial`, reachedSome ? '1' : '0');
        }
        context.set(`${step.id}.output`, '');
        emitLog(onLog, flow.id, step.id, i, 'completed', '', msg, localizeStepError(err, getLangCache()));
        if (depth === 0) progress.completed++;
        progress.softFailures++;
        if (!isPartlyDelivered(err)) progress.retries++;
        if (step.outputKey) progress.pass?.failedKeys.add(step.outputKey);
        if (TELLING_STEPS.has(step.type)) {
          progress.told = progress.told === true || isPartlyDelivered(err);
          if (reachedSome) makeUpFor(progress, step);
        }
        progress.softFailureError ??= describeStepError(err, step, getLangCache());
        noteStep(flow.id, step, 'soft', startedAt, msg);
        sendLog(`⚠️ [${trace}] ${stepLabel} failed (isFailed=1), continuing: ${msg}`);
        continue;
      }

      const errorMsg = err instanceof Error ? err.message : String(err);
      const strings = getLangCache();
      emitLog(onLog, flow.id, step.id, i, 'error', undefined, errorMsg, localizeStepError(err, strings));
      noteStep(flow.id, step, 'hard', startedAt, errorMsg);
      sendLog(`❌ [${trace}] ${stepLabel} failed: ${errorMsg}`);

      for (let j = i + 1; j < flow.steps.length; j++) {
        emitLog(onLog, flow.id, flow.steps[j].id, j, 'skipped');
      }

      progress.failedStep ??= step;
      if (depth === 0) {
        if (!isPartlyDelivered(err)) progress.retries++;
        progress.error = errorMsg;
        progress.displayError = describeStepError(err, progress.failedStep, strings);
        progress.needsDownloadTools = err instanceof FlowUserError && err.key === 'flow.error.ytdlToolsMissing';
        return;
      }
      throw err;
    }
  }
}

function crossedBlockFailure(
  flow: FlowDefinition,
  onLog: LogCallback | undefined,
): { error: string; displayError: string } | null {
  const issue = checkBlockStructure(flow.steps);
  if (issue?.kind !== 'crossed') return null;
  const strings = getLangCache();
  const error = describeBlockIssue(issue);
  const displayError = t(strings, 'flow.error.blockStructure', {
    step: String(issue.index + 1),
    closer: t(strings, `flow.skill.${issue.closer}`),
    open: t(strings, `flow.skill.${issue.open}`),
  });
  flow.steps.forEach((step, j) => {
    if (j === issue.index) emitLog(onLog, flow.id, step.id, j, 'error', undefined, error, displayError);
    else emitLog(onLog, flow.id, step.id, j, 'skipped');
  });
  return { error, displayError };
}

export async function executeFlow(
  flow: FlowDefinition,
  deps: FlowExecutorDeps,
  onLog?: LogCallback,
  initialContext?: Record<string, string>,
  signal?: AbortSignal,
): Promise<FlowExecutionResult> {
  const ledger = new SeenLedger();
  const progress: RunProgress = { completed: 0, stopped: false, aborted: false, softFailures: 0, retries: 0 };
  const steps = (): Promise<FlowExecutionResult> => runWithSeenLedger(ledger, () => settledRun(ledger, progress, () => runFlowSteps(flow, deps, progress, onLog, initialContext, signal)));
  const { result, usage } = await measureTokens(
    () => (initialContext?.[SCRATCH_RUN_KEY] === '1' ? runWithScratchCheckpoints(steps) : steps()),
  );
  if (usage.input + usage.output > 0 && !isBuiltinFlowId(flow.id)) {
    recordFlowTokens({ flowId: flow.id, input: usage.input, output: usage.output });
  }
  return { ...result, tokenUsage: usage };
}

async function settledRun(
  ledger: SeenLedger,
  progress: RunProgress,
  run: () => Promise<FlowExecutionResult>,
): Promise<FlowExecutionResult> {
  let whole: SeenOutcome = 'failed';
  let finished = false;
  try {
    const result = await run();
    finished = result.success && !result.aborted && progress.told !== false;
    const retried = progress.retries > 0 || (!result.success && progress.error === undefined);
    if (result.aborted) whole = progress.stoppedAfterDelivery ? (progress.retries > 0 ? 'failed' : 'ack') : 'unreached';
    else whole = retried ? 'failed' : 'ack';
    return result;
  } finally {
    await ledger.settleRun(whole, finished).catch((err: unknown) => {
      sendLog(`⚠️ [Flow] Could not settle the seen cache: ${err instanceof Error ? err.message : String(err)}`);
    });
  }
}

async function runFlowSteps(
  flow: FlowDefinition,
  deps: FlowExecutorDeps,
  progress: RunProgress,
  onLog?: LogCallback,
  initialContext?: Record<string, string>,
  signal?: AbortSignal,
): Promise<FlowExecutionResult> {
  const context = new RunContext();

  const copied = await clipboard.readText();
  context.set('clipboard', copied);
  if (readsClipboard(flow)) hideClipboardText(copied);
  context.set('timestamp', new Date().toISOString());
  context.set('flow.name', flow.name);

  for (const variable of flow.variables ?? []) {
    context.set(`${FLOW_VAR_PREFIX}.${variable.key}`, variable.value);
  }

  if (initialContext) {
    for (const [k, v] of Object.entries(initialContext)) {
      context.set(k, v);
    }
  }
  context.sealed = true;

  const trace = flowTrace(flow);
  const crossed = crossedBlockFailure(flow, onLog);
  if (crossed) {
    sendLog(`❌ [${trace}] Refused to run: ${crossed.error}`);
    return {
      flowId: flow.id,
      success: false,
      outputs: outputsOf(context),
      error: crossed.error,
      displayError: crossed.displayError,
      completedSteps: 0,
      totalSteps: flow.steps.length,
      completedAt: new Date().toISOString(),
      softFailures: 0,
    };
  }
  sendLog(`▶️ [${trace}] Executing flow (${flow.steps.length} steps)`);

  await runRange(flow, 0, flow.steps.length, context, deps, onLog, progress, 0, trace, signal);

  if (progress.aborted) {
    return {
      flowId: flow.id,
      success: false,
      aborted: true,
      outputs: outputsOf(context),
      error: 'Aborted by user',
      displayError: t(getLangCache(), 'flow.error.aborted'),
      completedSteps: progress.completed,
      totalSteps: flow.steps.length,
      completedAt: new Date().toISOString(),
      softFailures: progress.softFailures,
    };
  }

  if (progress.error) {
    sendLog(`❌ [${trace}] Flow failed after ${progress.completed}/${flow.steps.length} steps — ${progress.error}`);
    return {
      flowId: flow.id,
      success: false,
      outputs: outputsOf(context),
      error: progress.error,
      displayError: progress.displayError,
      completedSteps: progress.completed,
      totalSteps: flow.steps.length,
      completedAt: new Date().toISOString(),
      softFailures: progress.softFailures,
      ...(progress.needsDownloadTools ? { needsDownloadTools: true } : {}),
    };
  }

  if (!progress.stopped) {
    sendLog(`✅ [${trace}] Flow completed (${progress.completed}/${flow.steps.length} steps)`);
  }

  return {
    flowId: flow.id,
    success: true,
    outputs: outputsOf(context),
    completedSteps: progress.completed,
    totalSteps: flow.steps.length,
    completedAt: new Date().toISOString(),
    finalOutput: progress.finalOutput,
    ...(progress.displayText ? { displayText: progress.displayText } : {}),
    lastLlmProvider: progress.lastLlmProvider,
    titleHint: progress.titleHint,
    softFailures: progress.softFailures,
    softFailureError: progress.softFailureError,
    ...((progress.buttons ?? progress.resultButtons) ? { buttons: progress.buttons ?? progress.resultButtons } : {}),
    ...(progress.savedFiles ? { savedFiles: progress.savedFiles } : {}),
    ...(progress.chatMedia ? { chatMedia: progress.chatMedia } : {}),
    ...(progress.offersMp3 ? { offersMp3: true } : {}),
    ...(progress.postCard ? { postCard: progress.postCard } : {}),
    ...(progress.needsDownloadTools ? { needsDownloadTools: true } : {}),
    ...(progress.toAgent ? { toAgent: progress.toAgent } : {}),
  };
}
