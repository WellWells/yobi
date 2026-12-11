import { clipboard } from 'electron';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { CaptureFormat, FlowButton } from '../../../shared/types';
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
import {
  BOT_PLATFORM_NAMES,
  BYOK_IMAGE_MAX_FILES,
  PROVIDER_ATTACHMENT_POLICIES,
  parseBotPlatform,
  isByokTargetUrl,
  isSocketBotPlatform,
  providerFromUrl,
} from '../../../shared/types';
import type { BotPlatform, SocketBotPlatform } from '../../../shared/types';
import {
  EMPTY_RECIPIENT_DIRECTORY, LINE_SELF_MAX_RECIPIENTS, botStepTargets, isRecipientId, pairedEntries, resolveTargetsForSend, splitTargets,
} from '../../../shared/botRecipients';
import type { RecipientDirectory } from '../../../shared/botRecipients';
import { parseAttachmentList, resolveSafeLocalAttachment } from '../../attachmentGuard';
import { unnamedForOthers } from './lineChatNames';
import { writtenLineAccount } from './lineStepAccount';
import { ensureHttpScheme, fetchAndParse } from '../../urlParser';
import { maskSecrets } from '../../../shared/secretMask';
import { shellEnvOf, stepShell } from '../shellValues';
import { isFetchableWebUrl } from '../../../shared/webUrl';
import { parseWebUrlList } from './urlList';
import { exportLlmAnswer } from './llmExport';
import { sendLog, sendWebNotification } from '../../helpers';
import { clipboardLane, llmLane, pageFetchLane } from '../lanes';
import { yieldRunSlot } from '../flowQueue';
import { CAPTION_BUDGET_KEY, withCaptionBudget } from '../captionBudget';
import { FlowAbortError, llmIdleTimeoutMs, resolveDelayMs, withAbort, withStepTimeout } from '../runtime';
import type { BotSendExtras, FlowExecutorDeps, TelegramSendAs } from '../types';
import { FlowUserError } from '../userError';
import * as fs from 'node:fs/promises';
import { getLangCache, t } from '../../i18n';
import { formatLimit, formatMegabytes, parseFlowButtons, withButtonImages, withButtonLinks } from '../../../shared/ytdl';
import { telegramSendLimitBytes } from '../../telegram/largeUpload';
import { LINE_ACTION_TEXT_MAX, LINE_CAROUSEL_MAX, type LineCarouselItem } from '../../line/pickCarousel';
import { isLineSendableImage, isLineSendableVideo, lineMenuFits, type LineMenuButton } from '../../line/flowMenu';
import { lineTextAbove } from '../../line/format';
import { appLinePcInUse, flowLineAccount, isPcAccount, resolveAppLineAccount } from '../../line/flowLineAccount';
import { lineSelfChatKey } from '../../lineSelf/accountKeys';
import { isBuiltinFlowId } from '../../../shared/builtinFlows';
import { sendersUntil } from './botSenders';
import { closePage, closeRunPages, openPage, runPageScript } from './browserPages';
import { inferTelegramSendAs } from '../interpolation';
import { appendMemory, buildMemoryAugmentedPrompt, parseAndStripNewMemory, readMemory, renderFlowMemorySection } from '../flowMemory';
import { renderFlowMemoryBlock } from '../../memory/memoryPrompt';
import { resolveMemory } from '../../memory/memoryContext';
import { workerWindowUnavailable } from '../../workerWindowError';
import { consoleFallbackEncoding, decodeShellOutput } from './shellOutput';
import { agentCommandEnvironment } from '../../shell/shellRun';
import { runShellProcess } from './shellProcess';

const execFileAsync = promisify(execFile);

export async function execShell(
  config: Record<string, string>,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<string> {
  const command = config.command ?? '';
  if (!command.trim()) {
    throw new FlowUserError('flow.error.requiredShellCommand', {}, 'The shell step has no command to run');
  }
  const { path: shell, syntax } = stepShell(config);
  const windowsPowerShell = process.platform === 'win32' && syntax === 'powershell';
  const cwd = (config.cwd ?? '').trim();
  const skillDir = (config.skillDir ?? '').trim();
  const agent = config.agentRun === 'true';
  const fallback = await consoleFallbackEncoding();
  const extra: Record<string, string> = { ...shellEnvOf(config), ...(skillDir ? { SKILL_DIR: skillDir } : {}) };
  const env = agent ? agentCommandEnvironment(extra) : Object.keys(extra).length > 0 ? { ...process.env, ...extra } : undefined;
  const options = { timeoutMs, ...(cwd ? { cwd } : {}), ...(env ? { env } : {}), ...(signal ? { signal } : {}) };
  const run = agent && windowsPowerShell
    ? runShellProcess(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command], options)
    : runShellProcess(command, [], { ...options, shell });
  try {
    const { stdout, stderr } = await run;
    return (decodeShellOutput(stdout, fallback) || decodeShellOutput(stderr, fallback)).trim();
  } catch (err) {
    throw readableShellError(err, command, fallback, timeoutMs);
  }
}

const SHELL_ERROR_DETAIL_MAX = 1_000;

function readableShellError(err: unknown, command: string, fallback: string | null, timeoutMs: number): unknown {
  if (!(err instanceof Error)) return err;
  const stderr = (err as { stderr?: unknown }).stderr;
  if (!Buffer.isBuffer(stderr) || !err.message.startsWith('Command failed:')) return err;
  const errorOutput = decodeShellOutput(stderr, fallback);
  const english = maskSecrets(`Command failed: ${command}\n${errorOutput}`, false);
  const fields = err as unknown as Record<string, unknown>;
  const detail = errorOutput.trim();
  const code = String(fields.code ?? '?');
  const shown = detail.length > SHELL_ERROR_DETAIL_MAX ? `${detail.slice(0, SHELL_ERROR_DETAIL_MAX)}…` : detail;
  let readable: FlowUserError;
  if (fields.killed === true) {
    readable = new FlowUserError('flow.error.stepTimeout', { seconds: String(Math.ceil(timeoutMs / 1_000)) }, english);
  } else if (detail) {
    readable = new FlowUserError('flow.error.shellFailed', { code, detail: shown }, english);
  } else {
    readable = new FlowUserError('flow.error.shellFailedQuiet', { code }, english);
  }
  for (const key of ['code', 'killed', 'signal'] as const) {
    if (key in err) Object.assign(readable, { [key]: fields[key] });
  }
  return readable;
}

export interface TrustedCallsOptions {
  command: string;
  cwd: string;
  skillDir?: string;
  timeoutMs: number;
  signal?: AbortSignal;
}

export async function execTrustedCalls(
  calls: readonly { file: string; args: readonly string[] }[],
  options: TrustedCallsOptions,
): Promise<string> {
  const fallback = await consoleFallbackEncoding();
  const deadline = Date.now() + options.timeoutMs;
  const stdout: Buffer[] = [];
  const stderr: Buffer[] = [];
  try {
    for (const call of calls) {
      const result = await execFileAsync(call.file, [...call.args], {
        ...(options.cwd ? { cwd: options.cwd } : {}),
        timeout: Math.max(1_000, deadline - Date.now()),
        encoding: 'buffer',
        windowsHide: true,
        env: agentCommandEnvironment(options.skillDir ? { SKILL_DIR: options.skillDir } : {}),
        ...(options.signal ? { signal: options.signal } : {}),
      });
      stdout.push(result.stdout);
      stderr.push(result.stderr);
    }
  } catch (err) {
    throw readableShellError(err, options.command, fallback, options.timeoutMs);
  }
  return (decodeShellOutput(Buffer.concat(stdout), fallback) || decodeShellOutput(Buffer.concat(stderr), fallback)).trim();
}

async function fetchPage(url: string): Promise<{ text: string; image: string }> {
  const { cleanedText, image = '' } = await pageFetchLane.runExclusive(
    () => fetchAndParse(url, { bodyText: true }),
  );
  return { text: cleanedText, image };
}

function nonWebUrlError(url: string): FlowUserError {
  return new FlowUserError('flow.error.httpUrlOnly', { url }, 'browser: only http:// and https:// pages can be fetched.');
}

export async function execBrowser(
  config: Record<string, string>,
  onOutput?: FlowExecutorDeps['onStepOutput'],
): Promise<string> {
  const url = config.url ?? '';
  const requireAll = config.requireAll === 'true';
  const urlArray = parseWebUrlList(url, config.__urlRows === 'true');
  if (requireAll && (!url.trim() || urlArray?.length === 0)) {
    throw new FlowUserError('flow.error.browserNoUrls', {}, 'browser: at least one page URL is required');
  }
  if (!url) {
    onOutput?.({ page1: '' });
    return '';
  }

  const includeImage = config.includeImage === 'true';

  const pageFields: Record<string, string> = Object.fromEntries(
    Array.from({ length: urlArray?.length || 1 }, (_, index) => [`page${index + 1}`, '']),
  );
  onOutput?.(pageFields);

  const isLoneUrl = !urlArray && !/\s/.test(url.trim());
  const urlPreview = isLoneUrl || url.length <= 120 ? url : `${url.slice(0, 120)}…`;
  sendLog(`🌐 [Flow] Browser step URL: ${urlPreview}`);

  if (urlArray && urlArray.length > 0) {
    if (includeImage) sendLog('🖼️ [Flow] Browser: cover image is single-URL only — skipped for batch input');
    sendLog(`🌐 [Flow] Batch URL input: ${urlArray.length} URLs detected`);
    const parts: string[] = [];
    let firstError: unknown;
    let blankRow: FlowUserError | undefined;
    for (let i = 0; i < urlArray.length; i++) {
      const batchUrl = urlArray[i];
      sendLog(`🌐 [${i + 1}/${urlArray.length}] Fetching: ${batchUrl}`);
      try {
        if (!batchUrl.trim()) {
          const blank = new FlowUserError('flow.error.browserBlankUrl', { number: String(i + 1) }, `browser: URL ${i + 1} is empty`);
          blankRow ??= blank;
          throw blank;
        }
        if (!isFetchableWebUrl(batchUrl)) throw nonWebUrlError(batchUrl);
        const { text } = await fetchPage(batchUrl);
        if (requireAll && !text.trim()) throw new Error('The page returned no readable text');
        parts.push(text);
        pageFields[`page${i + 1}`] = text;
        sendLog(`✅ [${i + 1}/${urlArray.length}] OK — ${text.length} chars`);
      } catch (err) {
        firstError ??= err;
        const msg = err instanceof Error ? err.message : String(err);
        sendLog(`❌ [${i + 1}/${urlArray.length}] Failed: ${msg}`);
      }
    }
    if (requireAll && parts.length !== urlArray.length) {
      if (blankRow) throw blankRow;
      const failed = String(urlArray.length - parts.length);
      const total = String(urlArray.length);
      const reason = firstError instanceof Error ? firstError.message : String(firstError);
      throw new FlowUserError('flow.error.browserIncomplete', { failed, total }, `browser: ${failed} of ${total} required pages could not be read — ${reason}`);
    }
    if (parts.length === 0) {
      if (urlArray.length === 1) throw firstError;
      const msg = firstError instanceof Error ? firstError.message : String(firstError);
      throw new Error(`browser: none of the ${urlArray.length} pages could be fetched — ${msg}`);
    }
    sendLog(`🌐 [Flow] Batch complete: ${parts.length}/${urlArray.length} succeeded`);
    onOutput?.(pageFields);
    return parts.join('\n\n---\n\n');
  }

  if (!isFetchableWebUrl(url)) throw nonWebUrlError(url);

  const { text, image } = await fetchPage(url);
  if (requireAll && !text.trim()) {
    throw new FlowUserError('flow.error.browserIncomplete', { failed: '1', total: '1' }, 'browser: the required page returned no readable text');
  }
  sendLog(`✅ [Flow] Browser: ${text.length} chars`);
  onOutput?.({ page1: text });

  if (includeImage) {
    sendLog(`🖼️ [Flow] Browser: cover image ${image ? `→ ${image}` : 'not found'}`);
    return JSON.stringify({ output: text, image });
  }

  return text;
}

export async function execBrowserOpen(config: Record<string, string>): Promise<string> {
  const url = ensureHttpScheme(config.url ?? '');
  if (!url) throw new FlowUserError('flow.error.browserOpenNoUrl', {}, 'browser_open requires a url');
  const flowId = (config.__flowId ?? '').trim();
  const show = config.show === 'true';
  const { id, title, url: finalUrl } = await openPage(url, { show, flowId });
  sendLog(`🌐 [Flow] Opened page ${id} → ${finalUrl}${show ? ' (visible)' : ''}`);
  return JSON.stringify({ id, title, url: finalUrl });
}

export async function execBrowserJs(config: Record<string, string>, timeoutMs: number): Promise<string> {
  const pageId = (config.page ?? '').trim();
  const code = config.code ?? '';
  if (!pageId) {
    throw new FlowUserError(
      'flow.error.noPage',
      {},
      'browser_js: no page handle (set page to a {{tab}} from browser_open)',
    );
  }
  if (!code.trim()) return '';
  return runPageScript(pageId, code, timeoutMs);
}

export function execBrowserClose(config: Record<string, string>): string {
  const handle = (config.page ?? '').trim();
  const flowId = (config.__flowId ?? '').trim();
  if (handle.toLowerCase() === 'all') {
    closeRunPages(flowId);
    sendLog('🧹 [Flow] Closed all pages opened by this run');
    return '';
  }
  const ok = closePage(handle);
  sendLog(ok ? `🧹 [Flow] Closed page ${handle}` : `⚠️ [Flow] No live page for handle ${handle}`);
  return '';
}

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

export function execClipboard(config: Record<string, string>): Promise<string> {
  return clipboardLane.runExclusive(async () => {
    const action = config.action ?? 'read';
    if (action === 'write') {
      await clipboard.writeText(config.text ?? '');
      return '';
    }
    return await clipboard.readText();
  });
}

export function execComment(config: Record<string, string>): string {
  return (config.note ?? '').trim();
}

export async function execDelay(config: Record<string, string>): Promise<string> {
  const ms = resolveDelayMs(config);
  await new Promise((resolve) => setTimeout(resolve, ms));
  return '';
}

export function execNotify(config: Record<string, string>): string {
  const title = config.title || 'Yobi';
  const body = config.body ?? '';
  sendWebNotification(title, body, 'info');
  sendLog(`📢 [Flow] ${title}: ${body}`);
  return body;
}

export async function execCapture(config: Record<string, string>, deps: FlowExecutorDeps): Promise<string> {
  if (!deps.captureScreen) throw new Error('Screen capture requires captureScreen dependency');
  const format = config.format === 'jpg' ? 'jpg' : 'png';
  const outputDir = (config.output ?? '').trim();
  return deps.captureScreen(format, outputDir || undefined);
}

function resolveAttachmentSendAs(
  attachmentType: string | undefined,
  attachment: string,
): TelegramSendAs {
  const choice = (attachmentType ?? 'auto').toLowerCase();
  if (choice === 'photo') return 'photo';
  if (choice === 'document') return 'document';
  if (choice === 'video') return 'video';
  if (choice === 'audio') return 'audio';
  if (/^https?:\/\//i.test(attachment)) return 'auto';
  return inferTelegramSendAs(attachment);
}

function resolveBotPlatform(config: Record<string, string>): BotPlatform {
  return parseBotPlatform(config.platform) ?? parseBotPlatform(config.__triggerPlatform) ?? 'telegram';
}

function lines(text: string): string[] {
  return text.split(/\r?\n/).map((line) => line.trim());
}

function stepButtons(config: Record<string, string>): BotSendExtras | undefined {
  const items = withButtonLinks(parseFlowButtons(config.buttons ?? ''), config.buttonLinks);
  if (items.length === 0) return undefined;
  const flowId = (config.__flowId ?? '').trim();
  if (!flowId || !(config.__botCommand ?? '').trim()) {
    sendLog('⚠️ [Bot] Buttons skipped — they rerun the flow\'s bot command, and this flow has none');
    return undefined;
  }
  const userId = Number(config.__triggerUserId);
  return { buttons: { flowId, items, ...(Number.isSafeInteger(userId) && userId !== 0 ? { userId } : {}) } };
}

function triggerMessageIn(config: Record<string, string>, chatId: number): number | undefined {
  const messageId = Number(config.__triggerMessageId);
  if (!Number.isSafeInteger(messageId) || messageId <= 0) return undefined;
  return (config.__triggerChatId ?? '').trim() === String(chatId) ? messageId : undefined;
}

function extrasFor(config: Record<string, string>, extras: BotSendExtras | undefined, chatId: number): BotSendExtras | undefined {
  const replyTo = replacesTrigger(config) ? undefined : triggerMessageIn(config, chatId);
  return replyTo ? { ...extras, replyTo } : extras;
}

function replacesTrigger(config: Record<string, string>): boolean {
  const value = (config.replaceTrigger ?? '').trim().toLowerCase();
  return (value === 'true' || value === '1') && config.__triggerIsInput === '1';
}

function replacesPressedVideo(config: Record<string, string>): boolean {
  const value = (config.replaceVideo ?? '').trim().toLowerCase();
  return (value === 'true' || value === '1') && config.__triggerIsVideo === '1';
}

function replacesPressedText(config: Record<string, string>): boolean {
  const value = (config.replaceText ?? '').trim().toLowerCase();
  return (value === 'true' || value === '1') && config.__triggerIsText === '1';
}

async function deleteReplacedTrigger(config: Record<string, string>, deps: FlowExecutorDeps, sentTo: readonly number[]): Promise<void> {
  if (!replacesTrigger(config) || !deps.deleteTelegramMessage) return;
  const chatId = Number(config.__triggerChatId);
  const messageId = sentTo.includes(chatId) ? triggerMessageIn(config, chatId) : undefined;
  if (messageId === undefined) return;
  const deleted = await deps.deleteTelegramMessage(chatId, messageId).catch(() => false);
  sendLog(deleted
    ? `🧹 [Bot] Deleted message ${messageId} in chat ${chatId}: the answer took its place`
    : `⚠️ [Bot] Could not delete message ${messageId} in chat ${chatId} (no right to here, or too old) — left as it is`);
}

interface LineChoices {
  cards: LineCarouselItem[];
  message: string;
  fallback: string;
  menu: LineMenuButton[];
}

function lineChoices(message: string, config: Record<string, string>): LineChoices {
  const items = withButtonImages(parseFlowButtons(config.buttons ?? ''), config.buttonImages);
  const command = (config.__botCommand ?? '').trim();
  if (items.length === 0 || !command) return { cards: [], message, fallback: message, menu: [] };
  const builtin = isBuiltinFlowId((config.__flowId ?? '').trim());
  const lineOf = (b: FlowButton): string => (builtin ? b.input : `/${command} ${b.input}`);
  const carded = items
    .filter((b) => b.image && isLineSendableImage(b.image) && lineOf(b).length <= LINE_ACTION_TEXT_MAX)
    .slice(0, LINE_CAROUSEL_MAX);
  const withHints = (choices: readonly FlowButton[]): string => {
    if (choices.length === 0) return message;
    const lines = choices.map((b) => t(getLangCache(), 'flow.bot.buttonHint', { label: b.label, command: lineOf(b) }));
    return lineTextAbove(message, lines.join('\n'));
  };
  const rest = items.filter((b) => !carded.includes(b));
  return {
    cards: carded.map((b) => ({ label: b.label, image: b.image ?? '', text: lineOf(b) })),
    message: withHints(rest),
    fallback: withHints(items),
    menu: rest.map((b) => ({ label: b.label, line: lineOf(b), ...(b.rowStart ? { rowStart: true } : {}) })),
  };
}

async function requireTelegramSize(attachment: string, producedFiles: readonly string[]): Promise<void> {
  if (!producedFiles.includes(attachment)) return;
  let size: number;
  try {
    size = (await fs.stat(attachment)).size;
  } catch {
    return;
  }
  const limit = telegramSendLimitBytes();
  if (size <= limit) return;
  throw new FlowUserError(
    'flow.error.botFileTooLarge',
    { size: formatMegabytes(size), limit: formatLimit(limit) },
    `The file is ${formatMegabytes(size)}; this Telegram bot can send up to ${formatLimit(limit)}`,
  );
}

function attachmentAllowlist(config: Record<string, string>): string[] {
  try {
    const parsed: unknown = JSON.parse(config.__attachmentAllowlist ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function nothingToSend(): FlowUserError {
  return new FlowUserError('flow.error.requiredBotMessage', {}, 'The bot step has no message and no attachment, so nothing was sent');
}

export async function execBot(
  config: Record<string, string>,
  stepDeps: FlowExecutorDeps,
  signal?: AbortSignal,
): Promise<string> {
  const deps = sendersUntil(stepDeps, signal);
  const message = config.message ?? '';
  const explicitAttachment = (config.attachment ?? '').trim();
  const legacyMagicPath = (config.__magicUploadPath ?? '').trim();
  const legacyMagicCaption = (config.__magicUploadCaption ?? '').trim();

  const platform = resolveBotPlatform(config);
  const tokens = splitTargets(botStepTargets(config));
  const written = platform === 'lineSelf' ? writtenInStep(config) : undefined;
  const { targets: rawTargets, everyone, picked } = await resolveNamedRecipients(tokens, platform, deps, written);
  const originalChatIdsTemplate = (config.__originalChatIdsTemplate ?? '').trim();

  if (platform === 'line') {
    const choices = lineChoices(message, config);
    return execBotLine(deps, {
      message: choices.message,
      cards: choices.cards,
      cardsFallback: choices.fallback,
      cardsAltText: message,
      menu: choices.menu,
      menuText: message,
      attachmentType: (config.attachmentType ?? '').trim(),
      explicitAttachment,
      preview: config.preview ?? '',
      legacyMagicPath,
      legacyMagicCaption,
      rawTargets,
      originalChatIdsTemplate,
      everyone,
    });
  }

  if (isSocketBotPlatform(platform)) {
    return execBotSocket(platform, config, deps, {
      message, explicitAttachment, legacyMagicPath, legacyMagicCaption, rawTargets, originalChatIdsTemplate, everyone, picked,
    });
  }

  const explicitIds = rawTargets
    .map(Number)
    .filter((n) => Number.isFinite(n) && n !== 0);

  const invalidTargets = rawTargets.filter((value) => {
    const numeric = Number(value);
    return !Number.isFinite(numeric) || numeric === 0;
  });
  if (invalidTargets.length > 0) {
    sendLog(`⚠️ [Bot] Ignoring non-numeric Telegram recipient(s): ${invalidTargets.join(', ')} — pick the target from the recipient picker`);
  }

  const chatIdsWereConfiguredButEmpty = originalChatIdsTemplate !== '' && explicitIds.length === 0 && !everyone;

  if (chatIdsWereConfiguredButEmpty) {
    sendLog('⚠️ [Bot] chatIds resolved to empty (no trigger context) — skipping send');
    return explicitAttachment || message || legacyMagicPath;
  }

  async function broadcast(
    onChat: (chatId: number) => Promise<void>,
    onUser: (user: { userId: number; username?: string; firstName?: string }) => Promise<void>,
  ): Promise<void> {
    if (explicitIds.length > 0) {
      for (const chatId of explicitIds) await onChat(chatId);
      return;
    }
    const pairedUsers = deps.getPairedUsers?.() ?? [];
    if (pairedUsers.length === 0) {
      throw new FlowUserError('flow.error.noPairedUsers', { bot: 'Telegram' }, 'No paired Telegram users found');
    }
    for (const user of pairedUsers) await onUser(user);
  }

  const extras = stepButtons(config);
  const attachment = explicitAttachment || legacyMagicPath;
  const album = attachment.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (album.length > 1) {
    if (!deps.sendTelegramAlbum) throw new Error('sendTelegramAlbum not configured in FlowExecutorDeps');
    const sendAlbum = deps.sendTelegramAlbum;
    const authorizedPaths = attachmentAllowlist(config);
    for (const file of album) await requireTelegramSize(file, authorizedPaths);
    const text = (explicitAttachment ? message : legacyMagicCaption).trim() || undefined;
    const textAfter = (config.albumText ?? '').trim() === 'after' && text ? text : '';
    const caption = textAfter ? undefined : text;
    const items = extras?.buttons?.items ?? [];
    const buttonsLine = items.length === 1
      ? t(getLangCache(), 'flow.bot.albumButton', { label: items[0].label })
      : t(getLangCache(), 'flow.bot.albumButtons');
    const followUp = textAfter || (extras ? buttonsLine : '');
    const sendFollowUp = followUp ? deps.sendTelegramMessage : undefined;
    const albumTo = (target: number): Promise<void> => {
      const replyTo = replacesTrigger(config) ? undefined : triggerMessageIn(config, target);
      return replyTo ? sendAlbum(target, album, caption, authorizedPaths, replyTo) : sendAlbum(target, album, caption, authorizedPaths);
    };
    await broadcast(
      async (chatId) => {
        await albumTo(chatId);
        if (sendFollowUp) await sendFollowUp(chatId, followUp, extras);
      },
      async (user) => {
        await albumTo(user.userId);
        if (sendFollowUp) await sendFollowUp(user.userId, followUp, extras);
      },
    );
    sendLog(`📤 [Bot] Sent an album of ${album.length} files${sendFollowUp ? (textAfter ? ', its text after it' : ', its buttons after it') : ''}`);
    await deleteReplacedTrigger(config, deps, explicitIds);
    return attachment;
  }
  if (attachment) {
    if (!deps.sendTelegramFile) throw new Error('sendTelegramFile not configured in FlowExecutorDeps');
    const sendFile = deps.sendTelegramFile;
    const sendMessageFallback = deps.sendTelegramMessage;
    const sendAs = resolveAttachmentSendAs(config.attachmentType, attachment);
    const text = (explicitAttachment ? message : legacyMagicCaption).trim();
    const caption = text || undefined;
    const isRemote = /^https?:\/\//i.test(attachment);
    const authorizedPaths = attachmentAllowlist(config);
    await requireTelegramSize(attachment, authorizedPaths);

    const sendToTarget = async (target: number, label: string): Promise<void> => {
      const pressed = replacesPressedVideo(config) && sendAs === 'video' && !isRemote ? triggerMessageIn(config, target) : undefined;
      if (pressed !== undefined && deps.editTelegramVideo) {
        try {
          await deps.editTelegramVideo(target, pressed, attachment, caption, authorizedPaths, extras);
          sendLog(`📤 [Bot] Put ${attachment} in place of the video of message ${pressed} in ${label}`);
          return;
        } catch (err: unknown) {
          signal?.throwIfAborted();
          sendLog(`⚠️ [Bot] Could not edit message ${pressed} in ${label} (${err instanceof Error ? err.message : String(err)}); sending the video as a new message`);
        }
      }
      const targetExtras = extrasFor(config, extras, target);
      try {
        await sendFile(target, attachment, sendAs, caption, authorizedPaths, targetExtras);
        sendLog(`📤 [Bot] Sent ${sendAs} to ${label}: ${attachment}`);
      } catch (err: unknown) {
        signal?.throwIfAborted();
        const reason = err instanceof Error ? err.message : String(err);
        if (isRemote && caption && sendMessageFallback) {
          sendLog(`⚠️ [Bot] ${sendAs} send failed (${reason}); resending as text without the image`);
          await sendMessageFallback(target, caption, targetExtras);
          sendLog(`📤 [Bot] Sent text (no image) to ${label}`);
          return;
        }
        throw err;
      }
    };

    await broadcast(
      (chatId) => sendToTarget(chatId, `chat ${chatId}`),
      (user) => sendToTarget(user.userId, `user ${user.userId}`),
    );
    await deleteReplacedTrigger(config, deps, explicitIds);
    return attachment;
  }

  if (!message.trim()) throw nothingToSend();
  if (!deps.sendTelegramMessage) throw new Error('Telegram bot is not configured in FlowExecutorDeps');
  const sendMessage = deps.sendTelegramMessage;
  const editPressed = async (chatId: number): Promise<boolean> => {
    const pressed = replacesPressedText(config) ? triggerMessageIn(config, chatId) : undefined;
    if (pressed === undefined || !deps.editTelegramText) return false;
    try {
      await deps.editTelegramText(chatId, pressed, message, extras);
      sendLog(`📤 [Bot] Put the new text in place of message ${pressed} in chat ${chatId}`);
      return true;
    } catch (err: unknown) {
      signal?.throwIfAborted();
      sendLog(`⚠️ [Bot] Could not edit message ${pressed} in chat ${chatId} (${err instanceof Error ? err.message : String(err)}); sending a new message`);
      return false;
    }
  };
  await broadcast(
    async (chatId) => {
      if (await editPressed(chatId)) return;
      await sendMessage(chatId, message, extrasFor(config, extras, chatId));
      sendLog(`📤 [Bot] Sent to chat ${chatId}`);
    },
    async (user) => {
      await sendMessage(user.userId, message, extrasFor(config, extras, user.userId));
      sendLog(`📤 [Bot] Sent to user ${user.userId} (${user.username ?? user.firstName ?? ''})`);
    },
  );
  await deleteReplacedTrigger(config, deps, explicitIds);
  return message;
}

interface BotSendParts {
  message: string;
  cards?: LineCarouselItem[];
  cardsFallback?: string;
  cardsAltText?: string;
  menu?: LineMenuButton[];
  menuText?: string;
  attachmentType?: string;
  explicitAttachment: string;
  preview: string;
  legacyMagicPath: string;
  legacyMagicCaption: string;
  rawTargets: string[];
  originalChatIdsTemplate: string;
  everyone: boolean;
}

async function resolveNamedRecipients(
  tokens: string[],
  platform: BotPlatform,
  deps: FlowExecutorDeps,
  written: (token: string) => boolean = () => true,
): Promise<{ targets: string[]; everyone: boolean; picked: ReadonlySet<string> }> {
  const own = tokens.filter(written);
  const filled = tokens.filter((token) => !written(token));
  if (tokens.every((token) => isRecipientId(token, platform))) return { targets: tokens, everyone: false, picked: new Set(own) };
  const directory = await recipientDirectory(deps);
  const mine = resolveTargetsForSend(own, platform, directory);
  const theirs = resolveTargetsForSend(filled, platform, { ...directory, entries: pairedEntries(directory) });
  const everyone = mine.everyone || theirs.everyone;
  const targets = everyone ? [] : [...new Set([...mine.targets, ...theirs.targets])];
  const missing = [...mine.missing, ...theirs.missing];
  if (missing.length > 0) {
    const bot = BOT_PLATFORM_NAMES[platform];
    const names = missing.join(', ');
    if (targets.length === 0 && !everyone) {
      throw new FlowUserError('flow.error.botRecipientUnknown', { names, bot }, `No paired ${bot} chat matches: ${names}`);
    }
    sendLog(`⚠️ [Bot] No paired ${bot} chat matches ${names} — sending to the others`);
  }
  return { targets, everyone, picked: new Set(mine.targets) };
}

async function recipientDirectory(deps: FlowExecutorDeps): Promise<RecipientDirectory> {
  return deps.getBotRecipients ? deps.getBotRecipients().catch(() => EMPTY_RECIPIENT_DIRECTORY) : EMPTY_RECIPIENT_DIRECTORY;
}

export function writtenInStep(config: Record<string, string>): (token: string) => boolean {
  const template = config.__originalChatIdsTemplate;
  if (template === undefined) return () => true;
  const written = new Set(splitTargets(template).filter((token) => !token.includes('{{')));
  const asking = (config.__triggerChatId ?? '').trim();
  return (token) => written.has(token) || (asking !== '' && token === asking);
}


async function lineSelfStepAccount(config: Record<string, string>, deps: FlowExecutorDeps): Promise<{ id: string; name: string } | null> {
  const arg = writtenLineAccount(config);
  if (deps.lineAccount) return isPcAccount(arg) ? null : deps.lineAccount(arg);
  return flowLineAccount(arg, resolveAppLineAccount, appLinePcInUse);
}

function inLineAccount(account: string, chatId: string): string {
  return chatId.includes('/') ? chatId : lineSelfChatKey(account, chatId);
}

function namedAccountOff(err: unknown, account: { id: string; name: string } | null): unknown {
  if (!account || !(err instanceof FlowUserError) || err.key !== 'flow.error.lineSelfAccountOff') return err;
  return new FlowUserError(err.key, { name: account.name }, err.message);
}

interface SocketSendParts {
  message: string;
  explicitAttachment: string;
  legacyMagicPath: string;
  legacyMagicCaption: string;
  rawTargets: string[];
  originalChatIdsTemplate: string;
  everyone: boolean;
  picked: ReadonlySet<string>;
}

async function execBotSocket(
  platform: SocketBotPlatform,
  config: Record<string, string>,
  deps: FlowExecutorDeps,
  parts: SocketSendParts,
): Promise<string> {
  const name = BOT_PLATFORM_NAMES[platform];
  const { message, explicitAttachment, legacyMagicPath, legacyMagicCaption, rawTargets } = parts;
  const attachment = explicitAttachment || legacyMagicPath;
  if (parts.originalChatIdsTemplate !== '' && rawTargets.length === 0 && !parts.everyone) {
    sendLog(`⚠️ [Bot] ${name} recipients resolved to empty (no trigger context) — skipping send`);
    return attachment || message;
  }
  if (!deps.sendSocketBot) throw new Error(`${name} bot is not configured in FlowExecutorDeps`);
  const recipients = [...new Set(rawTargets.length > 0
    ? rawTargets
    : (deps.getSocketBotPairedUsers?.(platform) ?? []).map((user) => user.userId))];
  if (recipients.length === 0) {
    throw new FlowUserError('flow.error.noPairedUsers', { bot: name }, `No paired ${name} users found`);
  }
  if (platform === 'lineSelf' && recipients.length > LINE_SELF_MAX_RECIPIENTS) {
    const vars = { count: String(recipients.length), max: String(LINE_SELF_MAX_RECIPIENTS) };
    throw new FlowUserError('flow.error.lineSelfTooManyRecipients', vars, `This LINE PC step names ${vars.count} chats; one step may send to at most ${vars.max}, so nothing was sent`);
  }
  const account = platform === 'lineSelf' ? await lineSelfStepAccount(config, deps) : null;

  const caption = attachment ? (explicitAttachment ? message : legacyMagicCaption).trim() : message;
  const allowlist = attachmentAllowlist(config);
  const photo = (config.attachmentType ?? '').trim() === 'photo';
  const files: string[] = [];
  const links: string[] = [];
  const pictures: string[] = [];
  for (const item of lines(attachment).filter(Boolean)) {
    if (/^https?:\/\//i.test(item)) (photo ? pictures : links).push(item);
    else files.push(await resolveSafeLocalAttachment(item, allowlist));
  }
  const text = [caption.trim(), ...links].filter(Boolean).join('\n');
  const buttons = socketButtons(config);
  if (!text && files.length === 0 && pictures.length === 0) throw nothingToSend();

  const askingChat = (config.__triggerChatId ?? '').trim();
  const askingMessage = (config.__triggerMessageId ?? '').trim();
  for (const chatId of recipients) {
    const target = account ? inLineAccount(account.id, chatId) : chatId;
    try {
      await deps.sendSocketBot(platform, target, {
        text,
        ...(files.length > 0 ? { files } : {}),
        ...(pictures.length > 0 ? { pictures } : {}),
        ...(buttons.length > 0 ? { buttons } : {}),
        ...(askingMessage && chatId === askingChat ? { replyTo: askingMessage } : {}),
        ...(platform === 'lineSelf' && parts.picked.has(chatId) ? { picked: true as const } : {}),
      });
    } catch (err: unknown) {
      throw platform === 'lineSelf' ? await unnamedForOthers(namedAccountOff(err, account), config, deps) : err;
    }
    sendLog(`📤 [Bot] Sent to ${name} chat ${target}${files.length > 0 ? ` with ${files.length} file(s)` : ''}`);
  }
  return attachment || message;
}

function socketButtons(config: Record<string, string>): Array<{ label: string; line: string; rowStart?: boolean }> {
  const items = parseFlowButtons(config.buttons ?? '');
  const command = (config.__botCommand ?? '').trim();
  if (items.length === 0 || !command) return [];
  const builtin = isBuiltinFlowId((config.__flowId ?? '').trim());
  return items.map((b) => ({ label: b.label, line: builtin ? b.input : `/${command} ${b.input}`, ...(b.rowStart ? { rowStart: true } : {}) }));
}

async function sendLineTextToAll(
  deps: FlowExecutorDeps,
  recipients: string[],
  text: string,
): Promise<void> {
  if (!deps.sendLineMessage) throw new Error('LINE bot is not configured in FlowExecutorDeps');
  const send = deps.sendLineMessage;
  for (const userId of recipients) {
    await send(userId, text);
    sendLog(`📤 [Bot] Sent to LINE user ${userId}`);
  }
}

async function sendLineMediaList(
  deps: FlowExecutorDeps,
  recipients: string[],
  items: string[],
  previews: string[],
  caption: string,
): Promise<string> {
  const links: string[] = [];
  let sent = 0;
  for (const [index, item] of items.entries()) {
    const preview = previews[index] ?? '';
    if (isLineSendableImage(item)) {
      if (!deps.sendLineImage) throw new Error('sendLineImage not configured in FlowExecutorDeps');
      for (const userId of recipients) await deps.sendLineImage(userId, item);
      sent++;
    } else if (isLineSendableVideo(item, preview)) {
      if (!deps.sendLineVideo) throw new Error('sendLineVideo not configured in FlowExecutorDeps');
      for (const userId of recipients) await deps.sendLineVideo(userId, item, preview);
      sent++;
    } else if (/^https?:\/\//i.test(item)) {
      links.push(item);
    } else {
      sendLog(`⚠️ [Bot] LINE cannot deliver the local file ${item} — skipped`);
    }
  }
  if (sent > 0) sendLog(`📤 [Bot] Sent ${sent} image(s)/video(s) to ${recipients.length} LINE user(s)`);
  const text = [caption, ...links].filter(Boolean).join('\n');
  if (text) await sendLineTextToAll(deps, recipients, text);
  if (sent === 0 && !text) {
    throw new FlowUserError(
      'flow.error.lineAttachmentUndeliverable',
      { file: items[0].split(/[\\/]/).pop() || items[0] },
      `LINE cannot send the local file ${items[0]} and the step has no message, so nothing was sent`,
    );
  }
  return items.join('\n');
}

async function sendLineCards(deps: FlowExecutorDeps, recipients: readonly string[], parts: BotSendParts): Promise<boolean> {
  const cards = parts.cards ?? [];
  if (cards.length === 0 || !deps.sendLineCarousel) return false;
  const altText = (parts.cardsAltText ?? '').split('\n').map((line) => line.trim()).filter(Boolean).join(' ');
  try {
    for (const userId of recipients) await deps.sendLineCarousel(userId, cards, altText);
    sendLog(`📤 [Bot] Sent ${cards.length} choices as cards to ${recipients.length} LINE user(s)`);
    return true;
  } catch (err: unknown) {
    sendLog(`⚠️ [Bot] LINE cards not sent (${err instanceof Error ? err.message : String(err)}) — every choice goes in the text`);
    return false;
  }
}

async function sendLineMenu(deps: FlowExecutorDeps, recipients: readonly string[], parts: BotSendParts): Promise<boolean> {
  const buttons = parts.menu ?? [];
  const text = (parts.menuText ?? '').trim();
  const image = parts.explicitAttachment;
  if (!deps.sendLineMenu || parts.attachmentType !== 'photo' || (parts.cards?.length ?? 0) > 0) return false;
  if (image.includes('\n') || !lineMenuFits(text, buttons)) return false;
  const altText = text.split('\n').map((line) => line.trim()).filter(Boolean).join(' ');
  const menu = { ...(isLineSendableImage(image) ? { image } : {}), text, buttons, altText };
  try {
    for (const userId of recipients) await deps.sendLineMenu(userId, menu);
    sendLog(`📤 [Bot] Sent ${buttons.length} choices as a menu card to ${recipients.length} LINE user(s)`);
    return true;
  } catch (err: unknown) {
    sendLog(`⚠️ [Bot] LINE menu card not sent (${err instanceof Error ? err.message : String(err)}) — the choices go in the text`);
    return false;
  }
}

async function execBotLine(
  deps: FlowExecutorDeps,
  parts: BotSendParts,
): Promise<string> {
  const { explicitAttachment, legacyMagicPath, legacyMagicCaption, rawTargets } = parts;

  if (parts.originalChatIdsTemplate !== '' && rawTargets.length === 0 && !parts.everyone) {
    sendLog('⚠️ [Bot] LINE recipients resolved to empty (no trigger context) — skipping send');
    return explicitAttachment || parts.message || legacyMagicPath;
  }

  const recipients = rawTargets.length > 0
    ? rawTargets
    : (deps.getLinePairedUsers?.() ?? []).map((user) => user.userId);
  if (recipients.length === 0) {
    throw new FlowUserError('flow.error.noPairedUsers', { bot: 'LINE' }, 'No paired LINE users found');
  }

  if (await sendLineMenu(deps, recipients, parts)) return explicitAttachment || (parts.menuText ?? '');

  const cardsSent = await sendLineCards(deps, recipients, parts);
  const message = cardsSent ? parts.message : parts.cardsFallback ?? parts.message;

  const attachment = explicitAttachment || legacyMagicPath;
  const caption = (explicitAttachment ? message : legacyMagicCaption).trim();
  const items = lines(attachment).filter(Boolean);
  const previews = lines(parts.preview);

  if (items.length > 1 || (items.length === 1 && isLineSendableVideo(items[0], previews[0] ?? ''))) {
    return sendLineMediaList(deps, recipients, items, previews, caption);
  }

  if (attachment && isLineSendableImage(attachment)) {
    if (!deps.sendLineImage) throw new Error('sendLineImage not configured in FlowExecutorDeps');
    const sendImage = deps.sendLineImage;
    for (const userId of recipients) {
      await sendImage(userId, attachment);
      sendLog(`📤 [Bot] Sent image to LINE user ${userId}: ${attachment}`);
    }
    if (caption) await sendLineTextToAll(deps, recipients, caption);
    return attachment;
  }

  if (attachment) {
    if (/^https?:\/\//i.test(attachment) && !caption) {
      sendLog(`⚠️ [Bot] LINE can only push https .jpg/.png as images (${attachment}) — sending the link as text`);
      await sendLineTextToAll(deps, recipients, attachment);
      return attachment;
    }
    if (!caption) {
      throw new FlowUserError(
        'flow.error.lineAttachmentUndeliverable',
        { file: attachment.split(/[\\/]/).pop() || attachment },
        `LINE cannot send the local file ${attachment} and the step has no message, so nothing was sent`,
      );
    }
    sendLog(`⚠️ [Bot] LINE cannot deliver local files or non-image URLs (${attachment}) — sending the message only`);
    await sendLineTextToAll(deps, recipients, caption);
    return attachment;
  }

  if (!message.trim()) {
    if (cardsSent) return '';
    throw nothingToSend();
  }
  await sendLineTextToAll(deps, recipients, message);
  return message;
}

export function execLoop(config: Record<string, string>): string {
  const input = config.input ?? '';
  if (input.trim() === '{{}}') {
    throw new FlowUserError('flow.error.loopInputEmptyRef', {}, 'Loop input is an empty reference {{}} — choose the list to loop over');
  }
  return input;
}
