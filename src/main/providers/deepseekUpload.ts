import type { WebContents } from 'electron';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { sleep } from './common';
import { PROVIDER_ATTACHMENT_POLICIES } from '../../shared/types';
import { attachmentRefusalFor } from '../../shared/attachmentFormats';
import { UploadError, probeDropTarget, withTrustedFileDrop } from './fileDrop';
import { DEEPSEEK_INPUT_SELECTOR } from './deepseekSendScript';

const UPLOAD_FILE_PATH = '/api/v0/file/upload_file';
const FETCH_FILES_PATH = '/api/v0/file/fetch_files';
const UPLOAD_START_TIMEOUT_MS = 10_000;
const POLL_MS = 250;
const IN_PROGRESS = new Set(['PENDING', 'PARSING']);
const PARSED = 'SUCCESS';
const BODY_EXCERPT_CHARS = 120;
const WAF_ACTION_HEADER = 'x-amzn-waf-action';
const WAF_SILENT_CHALLENGE = 'challenge';

interface ServerFile {
  id?: unknown;
  status?: unknown;
  file_name?: unknown;
}

interface ApiEnvelope {
  data?: { biz_code?: unknown; biz_msg?: unknown; biz_data?: unknown };
}

export interface DeepseekUploadState {
  started: number;
  uploaded: number;
  parsed: number;
  failure: string | null;
  challenged: number;
}

function pathOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return '';
  }
}

function headerValue(headers: Record<string, unknown> | undefined, name: string): string {
  if (!headers) return '';
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === name) return String(value ?? '');
  }
  return '';
}

function parseEnvelope(body: string): ApiEnvelope | null {
  try {
    const parsed = JSON.parse(body) as unknown;
    return parsed && typeof parsed === 'object' ? parsed as ApiEnvelope : null;
  } catch {
    return null;
  }
}

export class DeepseekUploadTracker {
  private started = 0;
  private failure: string | null = null;
  private challenged = 0;
  private readonly statuses = new Map<string, string>();

  noteRequest(url: string, method: string): void {
    if (method.toUpperCase() === 'POST' && pathOf(url) === UPLOAD_FILE_PATH) this.started += 1;
  }

  noteResponse(url: string, httpStatus: number, body: string, wafAction = ''): void {
    const route = pathOf(url);
    if (route !== UPLOAD_FILE_PATH && route !== FETCH_FILES_PATH) return;
    const envelope = parseEnvelope(body);
    const data = envelope?.data;
    if (route === UPLOAD_FILE_PATH) {
      if (httpStatus === 202 && wafAction.trim().toLowerCase() === WAF_SILENT_CHALLENGE) {
        this.challenged += 1;
        return;
      }
      if (httpStatus >= 400 || !data) {
        const excerpt = body.replace(/\s+/g, ' ').trim().slice(0, BODY_EXCERPT_CHARS);
        this.failure ??= `upload_file answered HTTP ${httpStatus}${excerpt ? ` (${excerpt})` : ''}`;
        return;
      }
      if (data.biz_code !== 0) {
        this.failure ??= `upload_file refused (biz_code ${String(data.biz_code)}: ${String(data.biz_msg ?? '')})`;
        return;
      }
      this.record(data.biz_data as ServerFile | undefined, true);
      return;
    }
    if (!data || data.biz_code !== 0) return;
    const files = (data.biz_data as { files?: unknown } | undefined)?.files;
    if (!Array.isArray(files)) return;
    for (const file of files) this.record(file as ServerFile, false);
  }

  private record(file: ServerFile | undefined, fromUpload: boolean): void {
    if (!file || typeof file.id !== 'string' || typeof file.status !== 'string') return;
    if (!fromUpload && !this.statuses.has(file.id)) return;
    this.statuses.set(file.id, file.status);
    if (file.status !== PARSED && !IN_PROGRESS.has(file.status)) {
      this.failure ??= `${typeof file.file_name === 'string' ? file.file_name : file.id} ended ${file.status}`;
    }
  }

  state(): DeepseekUploadState {
    let parsed = 0;
    for (const status of this.statuses.values()) if (status === PARSED) parsed += 1;
    return {
      started: this.started,
      uploaded: this.statuses.size,
      parsed,
      failure: this.failure,
      challenged: this.challenged,
    };
  }
}

async function checkFiles(paths: string[]): Promise<void> {
  const max = PROVIDER_ATTACHMENT_POLICIES.deepseek.maxFiles;
  if (paths.length > max) throw new UploadError('deepseek', 'too-many', `${paths.length} files exceeds cap ${max}`);
  for (const filePath of paths) {
    let size: number;
    try {
      size = (await fs.stat(filePath)).size;
    } catch (err) {
      throw new UploadError('deepseek', 'file-missing', `${path.basename(filePath)}: ${(err as Error).message}`);
    }
    const refusal = attachmentRefusalFor('deepseek', path.basename(filePath), size);
    if (refusal?.kind === 'tooLarge') {
      throw new UploadError('deepseek', 'too-large', `${path.basename(filePath)} is ${size} bytes, over ${refusal.maxBytes}`);
    }
    if (refusal?.kind === 'format') {
      throw new UploadError('deepseek', 'unsupported-type', `.${refusal.extension} is not on DeepSeek's list`);
    }
  }
}

type DebuggerMessage = (event: unknown, method: string, params: Record<string, unknown>) => void;

export async function uploadFilesToDeepseek(
  wc: WebContents,
  paths: string[],
  timeoutMs: number,
): Promise<string[]> {
  const log: string[] = [];
  const t0 = Date.now();
  const add = (m: string): void => { log.push(`+${Date.now() - t0}ms ${m}`); };

  await checkFiles(paths);
  add(`start ${paths.length} file(s)`);

  const probe = await probeDropTarget(wc, [DEEPSEEK_INPUT_SELECTOR]);
  if (!probe.found) throw new UploadError('deepseek', 'composer-missing', `no composer at ${probe.href}`);
  if (!(probe.w > 0 && probe.h > 0)) {
    throw new UploadError('deepseek', 'composer-missing', `degenerate rect ${probe.w}x${probe.h}`);
  }
  add(`composer @ ${Math.round(probe.x)},${Math.round(probe.y)} (${Math.round(probe.w)}x${Math.round(probe.h)})`);

  const dbg = wc.debugger;
  let attachedHere = false;
  if (!dbg.isAttached()) {
    try {
      dbg.attach('1.3');
      attachedHere = true;
    } catch (e) {
      throw new UploadError('deepseek', 'debugger-attach-failed', String((e as Error)?.message ?? e));
    }
  }

  const tracker = new DeepseekUploadTracker();
  const responses = new Map<string, { url: string; status: number; wafAction: string }>();
  const onMessage: DebuggerMessage = (_event, method, params) => {
    const requestId = String(params.requestId ?? '');
    if (method === 'Network.requestWillBeSent') {
      const request = params.request as { url?: string; method?: string } | undefined;
      tracker.noteRequest(request?.url ?? '', request?.method ?? '');
      return;
    }
    if (method === 'Network.responseReceived') {
      const response = params.response as { url?: string; status?: number; headers?: Record<string, string> } | undefined;
      const url = response?.url ?? '';
      const route = pathOf(url);
      if (route === UPLOAD_FILE_PATH || route === FETCH_FILES_PATH) {
        responses.set(requestId, { url, status: response?.status ?? 0, wafAction: headerValue(response?.headers, WAF_ACTION_HEADER) });
      }
      return;
    }
    if (method === 'Network.loadingFinished' && responses.has(requestId)) {
      const { url, status, wafAction } = responses.get(requestId)!;
      responses.delete(requestId);
      dbg.sendCommand('Network.getResponseBody', { requestId })
        .then((result: { body?: string }) => tracker.noteResponse(url, status, result?.body ?? '', wafAction))
        .catch(() => tracker.noteResponse(url, status, '', wafAction));
    }
  };

  dbg.on('message', onMessage);
  try {
    await dbg.sendCommand('Network.enable');
    await withTrustedFileDrop(wc, 'deepseek', probe, paths, async () => {
      add('drop dispatched');
      const deadline = Date.now() + timeoutMs;
      let startBy = Date.now() + UPLOAD_START_TIMEOUT_MS;
      let seenChallenges = 0;
      let state = tracker.state();
      while (Date.now() < deadline) {
        state = tracker.state();
        if (state.failure) throw new UploadError('deepseek', 'rejected', state.failure);
        if (state.parsed >= paths.length) {
          add(`all ${paths.length} attachment(s) uploaded and read`);
          return;
        }
        if (state.challenged > seenChallenges) {
          add(`upload_file held at a WAF challenge (${state.challenged}), waiting for the page to send it again`);
          seenChallenges = state.challenged;
          startBy = Date.now() + UPLOAD_START_TIMEOUT_MS;
        }
        if (state.started < paths.length + state.challenged && Date.now() > startBy) {
          throw new UploadError(
            'deepseek',
            'rejected',
            state.challenged
              ? 'upload_file answered HTTP 202 (WAF challenge) and the page did not send it again'
              : `only ${state.started}/${paths.length} file(s) accepted at the dropzone`,
          );
        }
        await sleep(POLL_MS);
      }
      throw new UploadError(
        'deepseek',
        'incomplete',
        `${state.uploaded}/${paths.length} uploaded, ${state.parsed} read`,
      );
    });
  } finally {
    dbg.removeListener('message', onMessage);
    if (attachedHere && dbg.isAttached()) {
      try { dbg.detach(); } catch { }
    }
  }
  return log;
}
