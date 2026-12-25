import type { CaptureFormat } from '../../../shared/types';
import { phaseProgress } from '../../../shared/stepProgress';
import { promptWithAttachedMaterial, promptWithCutMaterial, removeMaterialFile, writeMaterialFile } from './llmLongMaterial';
import { parseLlmExportFormats } from '../../../shared/fileOutputStep';
import { getProviderLabel, preparePromptForProvider, runAutomation } from '../../providers';
import { byokTargetTakesImages, runByokCompletion } from '../../providers/byokClient';
import { withByokImages } from '../../providers/byokImages';
import { parseUploadFailure } from '../../providers/fileDrop';
import { byokImagesFor, fetchOptionalImages, removeOptionalImages, withOptionalFiles } from './llmOptionalImages';
import { cachedLlmAnswer, llmAnswerKey, rememberLlmAnswer } from './llmAnswerCache';
import { resendIfGeminiCapFell } from '../../providers/geminiPromptTooLong';
import { attachmentRefusalFor, isByokImageFile, megabytesLabel } from '../../../shared/attachmentFormats';
import { repairSplitTableRows } from '../../../shared/markdownTableRepair';
import { BYOK_IMAGE_MAX_FILES, PROVIDER_ATTACHMENT_POLICIES, isByokTargetUrl, providerFromUrl } from '../../../shared/types';
import { parseAttachmentList, resolveSafeLocalAttachment } from '../../attachmentGuard';
import { exportLlmAnswer } from './llmExport';
import { sendLog } from '../../helpers';
import { llmLane } from '../lanes';
import { yieldRunSlot } from '../flowQueue';
import { CAPTION_BUDGET_KEY, withCaptionBudget } from '../captionBudget';
import { FlowAbortError, llmIdleTimeoutMs, withAbort, withStepTimeout } from '../runtime';
import type { FlowExecutorDeps } from '../types';
import { FlowUserError } from '../userError';
import * as fs from 'node:fs/promises';
import { appendMemory, buildMemoryAugmentedPrompt, parseAndStripNewMemory, readMemory, renderFlowMemorySection } from '../flowMemory';
import { renderFlowMemoryBlock } from '../../memory/memoryPrompt';
import { resolveMemory } from '../../memory/memoryContext';
import { workerWindowUnavailable } from '../../workerWindowError';

async function pageRefusalOf(providerUrl: string, filePath: string): Promise<string | null> {
  const { size } = await fs.stat(filePath);
  const refusal = attachmentRefusalFor(providerFromUrl(providerUrl), filePath, size);
  if (!refusal) return null;
  return refusal.kind === 'tooLarge'
    ? `takes files up to ${megabytesLabel(refusal.maxBytes)} MB`
    : `does not accept .${refusal.extension} files`;
}

async function resolveLlmAttachments(
  config: Record<string, string>,
  providerUrl: string,
): Promise<string[]> {
  const raw = (config.attachments ?? '').trim();
  if (!raw) return [];

  const providerLabel = getProviderLabel(providerUrl);
  const byok = isByokTargetUrl(providerUrl);
  if (byok && !byokTargetTakesImages(providerUrl)) {
    sendLog(`⚠️ [Flow] ${providerLabel} cannot take file attachments — sending the prompt as text only`);
    return [];
  }
  const maxFiles = byok ? BYOK_IMAGE_MAX_FILES : PROVIDER_ATTACHMENT_POLICIES[providerFromUrl(providerUrl)].maxFiles;
  if (maxFiles <= 0) {
    sendLog(`⚠️ [Flow] ${providerLabel} cannot take file attachments — sending the prompt as text only`);
    return [];
  }

  let authorizedPaths: string[] = [];
  try {
    const parsed: unknown = JSON.parse(config.__attachmentAllowlist ?? '[]');
    if (Array.isArray(parsed)) authorizedPaths = parsed.filter((v): v is string => typeof v === 'string');
  } catch {}

  const candidates = parseAttachmentList(raw);
  const resolved: string[] = [];
  for (const candidate of candidates) {
    if (byok && !isByokImageFile(undefined, candidate)) {
      sendLog(`⚠️ [Flow] Attachment skipped (${candidate}): ${providerLabel} takes only PNG, JPEG or WebP images`);
      continue;
    }
    try {
      const safePath = await resolveSafeLocalAttachment(candidate, authorizedPaths);
      const refusal = byok ? null : await pageRefusalOf(providerUrl, safePath);
      if (refusal) {
        sendLog(`⚠️ [Flow] Attachment skipped (${candidate}): ${providerLabel} ${refusal}`);
        continue;
      }
      resolved.push(safePath);
    } catch (err) {
      sendLog(`⚠️ [Flow] Attachment skipped (${candidate}): ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (resolved.length > maxFiles) {
    sendLog(`⚠️ [Flow] ${providerLabel} accepts at most ${maxFiles} file(s) — dropping ${resolved.length - maxFiles}`);
    return resolved.slice(0, maxFiles);
  }
  return resolved;
}

async function execLlmOnce(
  config: Record<string, string>,
  deps: FlowExecutorDeps,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<string> {
  const plain = { ...config, answerCache: '' };
  const prompt = withCaptionBudget(config.prompt ?? '', Number(config[CAPTION_BUDGET_KEY] ?? 0));
  if (!prompt.trim() || config.useMemory === 'true' || config.useUserMemory === 'true' || parseLlmExportFormats(config.exportFormat).length > 0) {
    return execLlm(plain, deps, timeoutMs, signal);
  }
  const providerUrl = config.provider || deps.getTargetUrl();
  const key = llmAnswerKey(providerUrl, prompt, config.imageUrls ?? '');
  const cached = cachedLlmAnswer(key);
  if (cached !== null) {
    sendLog(`♻️ [Flow] ${getProviderLabel(providerUrl)} answered this a moment ago — sending that answer again`);
    deps.onStepOutput?.({ text: cached, file: '', png: '', webp: '', pdf: '', isPartial: '0' });
    return cached;
  }
  const answer = await execLlm(plain, deps, timeoutMs, signal);
  rememberLlmAnswer(key, answer);
  return answer;
}

export async function execLlm(
  config: Record<string, string>,
  deps: FlowExecutorDeps,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<string> {
  if (config.answerCache === 'true') return execLlmOnce(config, deps, timeoutMs, signal);
  const prompt = config.prompt ?? '';
  deps.onStepOutput?.({ text: '', file: '', png: '', webp: '', pdf: '', isPartial: '0' });
  if (!prompt.trim()) {
    throw new FlowUserError('flow.error.requiredLlmPrompt', {}, 'The AI step prompt is empty, so nothing was sent');
  }
  if (config.progress === 'analyzing') deps.onStepProgress?.(phaseProgress('analyzing'));
  const idleMs = Math.min(llmIdleTimeoutMs(deps), timeoutMs);
  const providerUrl = config.provider || deps.getTargetUrl();
  const isByokTarget = isByokTargetUrl(providerUrl);

  const useMemory = config.useMemory === 'true';
  const flowId = (config.__flowId ?? '').trim();
  let effectivePrompt = withCaptionBudget(prompt, Number(config[CAPTION_BUDGET_KEY] ?? 0));
  const userMemory = config.useUserMemory === 'true' && config.useTools !== 'true'
    ? renderFlowMemoryBlock((await resolveMemory({ surface: 'flow', flowOptIn: true })).entries)
    : '';
  if (config.useTools === 'true') {
    const { runLlmWithTools } = await import('./llmWithTools');
    const { text, partial } = await withAbort(runLlmWithTools({
      goal: effectivePrompt,
      skill: (config.skill ?? '').trim(),
      providerUrl,
      attachments: await resolveLlmAttachments(config, providerUrl),
      memory: useMemory && flowId ? await flowMemorySection(flowId) : '',
      botRun: config.__botRun === '1',
      short: Number(config[CAPTION_BUDGET_KEY] ?? 0) > 0,
    }, deps, signal), signal);
    return handOnLlmAnswer(config, deps, { response: text, prompt: effectivePrompt, providerUrl, isPartial: partial }, signal);
  }
  if (userMemory) effectivePrompt = `${userMemory}\n\n${effectivePrompt}`;
  if (useMemory && flowId) {
    try {
      effectivePrompt = buildMemoryAugmentedPrompt(
        effectivePrompt,
        await readMemory(flowId),
        isByokTarget ? undefined : (p) => !preparePromptForProvider(p, providerUrl).truncated,
      );
    } catch (err) {
      sendLog(`⚠️ [Flow] Flow memory read failed, continuing without memory: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  let promptForModel = effectivePrompt;

  const optionalImages = await fetchOptionalImages(config.imageUrls ?? '', signal);
  let response: string;
  try {
    const optionalFiles = new Set(optionalImages?.files ?? []);
    const attachments = await resolveLlmAttachments(withOptionalFiles(config, optionalImages?.files ?? []), providerUrl);
    const requiredAttachments = attachments.filter((file) => !optionalFiles.has(file));
    const sendsOptional = requiredAttachments.length < attachments.length;

    if (isByokTarget) {
      const byokAbort = new AbortController();
      const images = await byokImagesFor(attachments, requiredAttachments, sendsOptional, () => getProviderLabel(providerUrl));
      const result = await withAbort(yieldRunSlot(() => withStepTimeout(
        runByokCompletion(providerUrl, withByokImages(promptForModel, images), idleMs, byokAbort.signal),
        timeoutMs,
        'llm',
        () => byokAbort.abort(),
        signal,
      )), signal);
      response = result.response;
    } else {
      const result = await withAbort(
        yieldRunSlot(() => llmLane.runExclusive(async () => {
          if (signal?.aborted) throw new FlowAbortError();
          return resendIfGeminiCapFell(async () => {
            const label = getProviderLabel(providerUrl);
            const workerWin = deps.ensureWorkerWin ? await deps.ensureWorkerWin() : deps.getWorkerWin();
            if (!workerWin || workerWin.isDestroyed()) throw workerWindowUnavailable();
            const send = (files: string[]) => withStepTimeout(
              runAutomation(workerWin, promptForModel, idleMs, providerUrl, files),
              timeoutMs,
              'llm',
              () => { workerWin.webContents.loadURL('about:blank').catch(() => {}); },
              signal,
            );
            const fits = (candidate: string): boolean => !preparePromptForProvider(candidate, providerUrl).truncated;
            const material = fits(effectivePrompt) ? '' : (config.material ?? '');
            const attached = material ? promptWithAttachedMaterial(effectivePrompt, material) : null;
            const roomForFile = PROVIDER_ATTACHMENT_POLICIES[providerFromUrl(providerUrl)].maxFiles > attachments.length;
            if (attached !== null && roomForFile && fits(attached)) {
              const file = await writeMaterialFile(material);
              try {
                promptForModel = preparePromptForProvider(attached, providerUrl).prompt;
                sendLog(`📎 [Flow] The text is over ${label}'s input — sending its ${material.length} characters as an attached file`);
                return await send([...attachments, file.file]);
              } catch (err) {
                const upload = parseUploadFailure(err instanceof Error ? err.message : String(err ?? ''));
                if (!upload || signal?.aborted) throw err;
                sendLog(`⚠️ [Flow] ${label} did not take the file (${upload.phase}) — sending the text cut to fit`);
              } finally {
                await removeMaterialFile(file.dir);
              }
            }
            const cut = material ? promptWithCutMaterial(effectivePrompt, material, fits) : null;
            if (cut) sendLog(`✂️ [Flow] Cut the text to ${cut.keptChars} of ${material.length} characters for ${label}; the instructions around it are whole`);
            const preparedPrompt = preparePromptForProvider(cut?.prompt ?? effectivePrompt, providerUrl);
            if (preparedPrompt.removedBlankLines) {
              sendLog(`✂️ [Flow] Removed blank lines for ${label} input`);
            }
            if (preparedPrompt.truncated) {
              sendLog(`✂️ [Flow] Truncated ${label} input to ${preparedPrompt.capLabel}`);
            }
            promptForModel = preparedPrompt.prompt;
            if (!sendsOptional) return send(attachments);
            try {
              return await send(attachments);
            } catch (err) {
              const upload = parseUploadFailure(err instanceof Error ? err.message : String(err ?? ''));
              if (!upload || signal?.aborted) throw err;
              sendLog(`⚠️ [Flow] ${getProviderLabel(providerUrl)} did not take the pictures (${upload.phase}) — sending the prompt as text only`);
              return send(requiredAttachments);
            }
          }, (cap) => sendLog(`✂️ [Flow] ${getProviderLabel(providerUrl)} takes only ${cap} characters now — sending the step again`));
        })),
        signal,
      );
      response = result.response;
    }
  } finally {
    if (optionalImages) await removeOptionalImages(optionalImages.dir);
  }
  return handOnLlmAnswer(config, deps, { response, prompt: promptForModel, providerUrl, isPartial: false }, signal);
}

async function flowMemorySection(flowId: string): Promise<string> {
  try {
    return renderFlowMemorySection(await readMemory(flowId));
  } catch (err) {
    sendLog(`⚠️ [Flow] Flow memory read failed, continuing without memory: ${err instanceof Error ? err.message : String(err)}`);
    return '';
  }
}

async function handOnLlmAnswer(
  config: Record<string, string>,
  deps: FlowExecutorDeps,
  answer: { response: string; prompt: string; providerUrl: string; isPartial: boolean },
  signal?: AbortSignal,
): Promise<string> {
  const { prompt, providerUrl } = answer;
  const flowId = (config.__flowId ?? '').trim();
  const files: Record<CaptureFormat, string> = { png: '', webp: '', pdf: '' };
  const isPartial = answer.isPartial ? '1' : '0';

  const response = repairSplitTableRows(answer.response);

  let finalResponse = response;
  if (config.useMemory === 'true' && flowId) {
    const { cleaned, newMemory } = parseAndStripNewMemory(response);
    finalResponse = cleaned;
    if (newMemory) {
      try {
        await appendMemory(flowId, newMemory);
        sendLog(`🧠 [Flow] Flow memory updated (+1 entry)`);
      } catch (err) {
        sendLog(`⚠️ [Flow] Flow memory write failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  if (config.saveToHistory === 'true' && deps.onSaveHistory) {
    await deps.onSaveHistory({
      prompt,
      response: finalResponse,
      providerLabel: getProviderLabel(providerUrl),
    });
  }
  const exportFormats = parseLlmExportFormats(config.exportFormat);
  if (exportFormats.length === 0) {
    deps.onStepOutput?.({ text: finalResponse, file: '', ...files, isPartial });
    return finalResponse;
  }
  const filePath = await exportLlmAnswer(config, deps, finalResponse, providerUrl, exportFormats, files, signal);
  if (signal?.aborted) throw new FlowAbortError();
  deps.onStepOutput?.({ text: finalResponse, file: filePath, ...files, isPartial });
  return filePath;
}
