import { providerAttachmentCapacity } from '../botChat/attachmentPlan';
import { deleteTempAttachments } from '../botChat/mediaTemp';
import { config } from '../config';
import { executeSkill } from '../flow/skills';
import { resolveStepTimeoutMs } from '../flow/runtime';
import type { FlowExecutorDeps } from '../flow/types';
import { sendLog } from '../helpers';
import { buildTaskInstruction } from '../i18n';
import { isSingleUrl, resolveUrlPrompt } from '../urlParser';
import { splitMapsQuestion } from '../mapQuestion';
import { startPlacePhotos } from '../mapPhotoDownload';
import { placeLineOf } from '../../shared/placeLine';

const URL_SHORTCUT_STEP_ID = 'url-shortcut';

export interface UrlShortcutOutcome {
  answer: string;
  title?: string;
  providerUrl: string;
  leadPhotos?: string[];
}

export interface UrlShortcutOptions {
  mapQuestions?: boolean;
  hotelReviews?: boolean;
  instruction?: string;
  preserveTarget?: boolean;
  onlyTarget?: boolean;
}

function withInstruction(prompt: string, instruction: string | undefined): string {
  const block = buildTaskInstruction(instruction ?? '', false, '');
  return block ? `${block}\n\n${prompt}` : prompt;
}

export async function runUrlShortcut(
  input: string,
  targetUrl: string,
  deps: FlowExecutorDeps,
  strings: Record<string, string>,
  signal?: AbortSignal,
  options: UrlShortcutOptions = {},
): Promise<UrlShortcutOutcome | null> {
  const text = input.trim();
  const mapQuestion = options.mapQuestions === true && splitMapsQuestion(text) !== null;
  const place = placeLineOf(text);
  if (!isSingleUrl(text) && !mapQuestion && !place) return null;

  const resolved = await resolveUrlPrompt(text, {
    langData: strings,
    youtubePrompt: config.youtubePrompt,
    targetUrl,
    ...(options.preserveTarget ? { preserveTarget: true } : {}),
    onLog: sendLog,
    ...(signal ? { signal } : {}),
    ...(options.hotelReviews ? { hotelReviews: true } : {}),
    ...(providerAttachmentCapacity(targetUrl) > 0 ? { pictures: true } : {}),
  });

  if ([text, place?.link].includes(resolved.prompt.trim())) return null;

  const providerUrl = resolved.forceProviderUrl ?? targetUrl;
  if (options.onlyTarget && providerUrl !== targetUrl) return null;
  const timeoutMs = resolveStepTimeoutMs('llm', deps);
  const { picture } = resolved;
  const photos = startPlacePhotos(resolved, signal);
  try {
    const answer = await executeSkill(
      'llm',
      URL_SHORTCUT_STEP_ID,
      {
        prompt: withInstruction(resolved.prompt, options.instruction),
        provider: providerUrl,
        ...(picture ? { attachments: picture, __attachmentAllowlist: JSON.stringify([picture]) } : {}),
      },
      deps,
      timeoutMs,
      signal,
    );
    const leadPhotos = await photos;
    return { answer, title: resolved.title, providerUrl, ...(leadPhotos.length > 0 ? { leadPhotos } : {}) };
  } finally {
    if (picture) await deleteTempAttachments([picture]);
  }
}
