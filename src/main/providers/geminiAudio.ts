import { openAsBlob } from 'node:fs';
import * as fs from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { extensionOf } from '../../shared/attachmentFormats';
import { estimateTokens } from '../../shared/tokenEstimate';
import { isGeminiApiBaseUrl } from '../../shared/types';
import { sendLog } from '../helpers';
import { meterReported } from '../tokenMeter';
import { assertEndpoint, BYOK_REQUEST_FAILED_PREFIX, ByokFailure, fetchWithByokTimeout, runOnByokKeys } from './byokClient';
import type { ByokEndpoint, ByokUsage } from './byokClient';
import { interactionsUrl, NO_GEMINI_KEY_ERROR, onAnotherKey, readInteraction } from './geminiVideo';

const AUDIO_MIMES: Readonly<Record<string, string>> = {
  flac: 'audio/flac',
  m4a: 'audio/m4a',
  mp3: 'audio/mp3',
  oga: 'audio/ogg',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  wav: 'audio/wav',
};

export function geminiApiHears(file: string): boolean {
  return extensionOf(file) in AUDIO_MIMES;
}

export function takesRecordings(baseUrl: string): boolean {
  return isGeminiApiBaseUrl(baseUrl) && new URL(baseUrl.trim()).protocol === 'https:';
}

export function onAnotherRecordingKey(err: unknown): boolean {
  if (err instanceof ByokFailure && [400, 413, 415].includes(err.status ?? 0)) return /api.?key/i.test(err.message);
  return onAnotherKey(err);
}

const TRANSCRIBE_MODEL = 'gemini-transcribe-1';

export const INLINE_MAX_BYTES = 14 * 1024 * 1024;

const ANSWER_TIMEOUT_MS = 180_000;
const UPLOAD_TIMEOUT_MS = 10 * 60_000;
const SHORT_TIMEOUT_MS = 30_000;
const READY_POLL_MS = 1_000;
const READY_TIMEOUT_MS = 60_000;

export interface AudioReading {
  text: string;
  cut: boolean;
  usage: ByokUsage | null;
}

interface UploadedFile {
  name: string;
  uri: string;
  state: string;
}

function uploadedFile(bodyText: string): UploadedFile {
  const parsed = JSON.parse(bodyText) as { file?: Partial<UploadedFile> } & Partial<UploadedFile>;
  const { name, uri, state } = parsed.file ?? parsed;
  if (!name || !/^files\/[\w-]+$/.test(name) || !uri) throw new Error(`${BYOK_REQUEST_FAILED_PREFIX}Gemini named no uploaded file`);
  return { name, uri, state: state ?? '' };
}

async function withUpload<T>(
  endpoint: ByokEndpoint,
  file: string,
  mimeType: string,
  signal: AbortSignal | undefined,
  use: (uri: string) => Promise<T>,
): Promise<T> {
  const { origin } = new URL(endpoint.baseUrl.trim());
  const key = { 'x-goog-api-key': endpoint.apiKey };
  const body = await openAsBlob(file);
  let uploadUrl = '';
  await fetchWithByokTimeout(`${origin}/upload/v1beta/files`, {
    method: 'POST',
    headers: {
      ...key,
      'Content-Type': 'application/json',
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(body.size),
      'X-Goog-Upload-Header-Content-Type': mimeType,
    },
    body: JSON.stringify({ file: { display_name: 'recording' } }),
  }, SHORT_TIMEOUT_MS, signal, (headers) => { uploadUrl = headers.get('x-goog-upload-url') ?? ''; });
  if (!uploadUrl || new URL(uploadUrl).origin !== origin) throw new Error(`${BYOK_REQUEST_FAILED_PREFIX}Gemini gave no address to upload to`);

  let uploaded = uploadedFile(await fetchWithByokTimeout(uploadUrl, {
    method: 'POST',
    headers: { 'X-Goog-Upload-Offset': '0', 'X-Goog-Upload-Command': 'upload, finalize' },
    body,
  }, UPLOAD_TIMEOUT_MS, signal));
  const address = `${origin}/v1beta/${uploaded.name}`;
  try {
    const readyBy = Date.now() + READY_TIMEOUT_MS;
    while (uploaded.state === 'PROCESSING') {
      if (Date.now() > readyBy) throw new Error(`${BYOK_REQUEST_FAILED_PREFIX}Gemini did not finish reading the upload`);
      await sleep(READY_POLL_MS, undefined, { signal });
      uploaded = uploadedFile(await fetchWithByokTimeout(address, { headers: key }, SHORT_TIMEOUT_MS, signal));
    }
    if (uploaded.state === 'FAILED') throw new Error(`${BYOK_REQUEST_FAILED_PREFIX}Gemini could not read the upload`);
    return await use(uploaded.uri);
  } finally {
    const deleted = fetchWithByokTimeout(address, { method: 'DELETE', headers: key }, SHORT_TIMEOUT_MS)
      .catch((err: unknown) => sendLog(`⚠️ [Recording] an uploaded recording was not deleted at Google, which removes it after 48 hours — ${String(err)}`));
    if (!signal?.aborted) await deleted;
  }
}

async function readOnKey(endpoint: ByokEndpoint, file: string, signal?: AbortSignal): Promise<AudioReading> {
  assertEndpoint(endpoint, false);
  const mimeType = AUDIO_MIMES[extensionOf(file)];
  const ask = async (sound: { data: string } | { uri: string }): Promise<AudioReading> => {
    const bodyText = await fetchWithByokTimeout(interactionsUrl(endpoint.baseUrl), {
      method: 'POST',
      headers: { 'x-goog-api-key': endpoint.apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: TRANSCRIBE_MODEL,
        store: false,
        input: [{ type: 'audio', ...sound, mime_type: mimeType }],
      }),
    }, ANSWER_TIMEOUT_MS, signal);
    const { text, usage, status } = readInteraction(bodyText);
    if (status !== 'completed' && !(text && status === 'incomplete')) throw new Error(`${BYOK_REQUEST_FAILED_PREFIX}Gemini did not finish the recording (status: ${status})`);
    if (usage) meterReported(usage.input, usage.output);
    return { text, cut: status === 'incomplete', usage };
  };
  const { size } = await fs.stat(file);
  if (size > INLINE_MAX_BYTES) return withUpload(endpoint, file, mimeType, signal, (uri) => ask({ uri }));
  return ask({ data: await fs.readFile(file, 'base64') });
}

export function readRecordingOnKey(targetUrl: string, file: string, signal?: AbortSignal, allowed: () => boolean = () => true): Promise<AudioReading> {
  return runOnByokKeys(targetUrl, async (endpoint) => {
    if (!allowed()) throw new Error('Switched off in Settings while the recording waited');
    return readOnKey(endpoint, file, signal);
  }, {
    signal,
    accept: (endpoint) => takesRecordings(endpoint.baseUrl),
    noneAccepted: NO_GEMINI_KEY_ERROR,
    failOver: onAnotherRecordingKey,
    estimate: (result) => ({ input: 0, output: estimateTokens(result.text) }),
  });
}
