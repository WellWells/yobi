import { isGeminiApiBaseUrl } from '../../shared/types';
import { estimateTokens } from '../../shared/tokenEstimate';
import { meterReported } from '../tokenMeter';
import {
  assertEndpoint,
  BYOK_CONFIG_INCOMPLETE_PREFIX,
  BYOK_REQUEST_FAILED_PREFIX,
  ByokFailure,
  fetchWithByokTimeout,
  runOnByokKeys,
} from './byokClient';
import type { ByokEndpoint, ByokUsage } from './byokClient';

export const VIDEO_READ_TIMEOUT_MS = 180_000;

export const NO_GEMINI_KEY_ERROR =
  'No Gemini API key in this selection — only generativelanguage.googleapis.com reads videos';

const TRANSCRIBE_PROMPT = [
  'Transcribe everything that is said in this video.',
  '',
  'OUTPUT RULES (critical):',
  '- Write the words as they are spoken, in the language they are spoken. Do not translate, summarize or comment.',
  '- Plain text in paragraphs, no timestamps.',
  '- If the video has little or no speech, describe what happens on screen instead, in order.',
].join('\n');

const DESCRIBE_PROMPT = [
  'Write down what this video says and shows.',
  '',
  'OUTPUT RULES (critical):',
  '- First the words as they are spoken, in the language they are spoken. Do not translate, summarize or comment.',
  '- Then a line "On screen:" and, in a few sentences, what happens and any text that appears.',
  '- Plain text, no timestamps.',
].join('\n');

export interface VideoReading {
  text: string;
  keyLabel: string;
  usage: ByokUsage | null;
}

export function interactionsUrl(baseUrl: string): string {
  return `${new URL(baseUrl.trim()).origin}/v1beta/interactions`;
}

export function buildVideoInteraction(model: string, videoUrl: string, prompt: string, mimeType?: string): Record<string, unknown> {
  return {
    model: model.trim().replace(/^models\//, ''),
    input: [
      { type: 'video', uri: videoUrl, ...(mimeType ? { mime_type: mimeType } : {}) },
      { type: 'text', text: prompt },
    ],
  };
}

interface InteractionBody {
  status?: unknown;
  steps?: Array<{ type?: unknown; content?: Array<{ type?: unknown; text?: unknown }> }>;
  usage?: { total_input_tokens?: unknown; total_output_tokens?: unknown };
}

export function readInteraction(bodyText: string): { text: string; usage: ByokUsage | null; status: string } {
  let body: InteractionBody;
  try {
    body = JSON.parse(bodyText) as InteractionBody;
  } catch {
    return { text: '', usage: null, status: 'unparseable' };
  }
  const text = (Array.isArray(body.steps) ? body.steps : [])
    .filter((step) => step?.type === 'model_output')
    .flatMap((step) => (Array.isArray(step.content) ? step.content : []))
    .map((part) => (part?.type === 'text' && typeof part.text === 'string' ? part.text : ''))
    .join('')
    .trim();
  const input = Number(body.usage?.total_input_tokens);
  const output = Number(body.usage?.total_output_tokens);
  const usage = body.usage && Number.isFinite(input) && Number.isFinite(output) ? { input, output } : null;
  return { text, usage, status: typeof body.status === 'string' ? body.status : 'unknown' };
}

interface VideoRequest {
  url: string;
  prompt: string;
  mimeType?: string;
}

async function readVideoOnKey(endpoint: ByokEndpoint, video: VideoRequest, signal?: AbortSignal): Promise<VideoReading> {
  assertEndpoint(endpoint, true);
  const bodyText = await fetchWithByokTimeout(
    interactionsUrl(endpoint.baseUrl),
    {
      method: 'POST',
      headers: { 'x-goog-api-key': endpoint.apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(buildVideoInteraction(endpoint.model ?? '', video.url, video.prompt, video.mimeType)),
    },
    VIDEO_READ_TIMEOUT_MS,
    signal,
  );
  const { text, usage, status } = readInteraction(bodyText);
  if (!text) throw new Error(`${BYOK_REQUEST_FAILED_PREFIX}Gemini returned no text (status: ${status})`);
  if (usage) meterReported(usage.input, usage.output);
  return { text, keyLabel: endpoint.label ?? 'key', usage };
}

export function transcribeYoutubeVideo(targetUrl: string, videoUrl: string, signal?: AbortSignal): Promise<VideoReading> {
  return readVideo(targetUrl, { url: videoUrl, prompt: TRANSCRIBE_PROMPT }, signal);
}

export function describeVideoFile(targetUrl: string, mp4Url: string, signal?: AbortSignal): Promise<VideoReading> {
  return readVideo(targetUrl, { url: mp4Url, prompt: DESCRIBE_PROMPT, mimeType: 'video/mp4' }, signal);
}

export function onAnotherKey(err: unknown): boolean {
  return err instanceof ByokFailure
    || (err instanceof Error && err.message.startsWith(BYOK_CONFIG_INCOMPLETE_PREFIX));
}

function readVideo(targetUrl: string, video: VideoRequest, signal?: AbortSignal): Promise<VideoReading> {
  return runOnByokKeys(targetUrl, (endpoint) => readVideoOnKey(endpoint, video, signal), {
    signal,
    accept: (endpoint) => isGeminiApiBaseUrl(endpoint.baseUrl),
    noneAccepted: NO_GEMINI_KEY_ERROR,
    failOver: onAnotherKey,
    estimate: (result) => ({ input: 0, output: estimateTokens(result.text) }),
  });
}
