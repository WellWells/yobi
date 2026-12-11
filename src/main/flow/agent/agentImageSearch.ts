import { sendLog } from '../../helpers';
import { SerpChallengeError, EngineBusyError } from '../../search/engines/gate';
import { FlowAbortError } from '../runtime';

export interface FoundPictureInfo {
  title: string;
  page: string;
  path?: string;
}

export interface FoundPictures {
  pictures: FoundPictureInfo[];
  results: number;
}

export type SearchImages = (query: string, count: number, signal?: AbortSignal) => Promise<FoundPictures>;

export const IMAGE_SEARCH_DEFAULT_COUNT = 6;
export const IMAGE_SEARCH_MAX_COUNT = 10;
export const MAX_IMAGE_SEARCH_CALLS_PER_RUN = 3;

const TITLE_CHARS = 90;

export const IMAGE_SEARCH_BRIEF = '- "image_search": Real PHOTOS from the web (person, place, thing), attached to your answer. config: "query" (REQUIRED). [+opts]';

export const IMAGE_SEARCH_LINE = `- "image_search": Find real PHOTOS on the web (a person, place, product, artwork) and attach them to your answer — the way to show the user what something looks like; links or image markdown never show. Not for making a new picture (draw_image). config keys: "query" (what to search, in the words a photo would be captioned with — a name alone usually; REQUIRED), "count" (photos to attach, 1-${IMAGE_SEARCH_MAX_COUNT}; default ${IMAGE_SEARCH_DEFAULT_COUNT}; "more" = ${IMAGE_SEARCH_MAX_COUNT}) → returns: the attached photos' titles and pages, and their paths for a connector that sends files. Photos already attached in this run are skipped, so calling it again gives new ones.`;

export interface ImageSearchContext {
  searchImages?: SearchImages;
  imageSearchCalls?: number;
  signal?: AbortSignal;
}

function readCount(value: string | undefined): number {
  const n = Number.parseInt((value ?? '').trim(), 10);
  if (!Number.isFinite(n)) return IMAGE_SEARCH_DEFAULT_COUNT;
  return Math.min(Math.max(n, 1), IMAGE_SEARCH_MAX_COUNT);
}

function shortTitle(title: string): string {
  const flat = title.replace(/\s+/g, ' ').trim();
  return flat.length > TITLE_CHARS ? `${flat.slice(0, TITLE_CHARS)}…` : flat;
}

export function imageSearchObservation(query: string, found: FoundPictures): { observation: string; status: 'ok' | 'error' } {
  const { pictures } = found;
  if (pictures.length === 0) {
    return found.results === 0
      ? { observation: `ERROR: No photo found for "${query}". Try other words once (the full name, the name in its own language, or a plainer description); otherwise tell the user none was found.`, status: 'error' }
      : { observation: `ERROR: The search found ${found.results} result(s) for "${query}" but none could be fetched as a photo. Try other words once; otherwise tell the user.`, status: 'error' };
  }
  const list = pictures.map((picture, index) => `${index + 1}. ${shortTitle(picture.title) || '(untitled)'} — ${picture.page || '(no page)'}`);
  const paths = pictures.map((picture) => picture.path).filter((name): name is string => Boolean(name));
  const onward = paths.length > 0 ? `\nTo also send them through a connector (a chat, a mail), put these paths in its file or attachment field: ${paths.join(', ')}.` : '';
  return {
    observation: [
      `Attached ${pictures.length} photo(s) found on the web for "${query}". They go out with your answer by themselves — no links, no image markdown.`,
      'You cannot see them: their titles and pages are all you know. Results for a name can include other people or things of that name; say so only when the titles suggest it.',
      ...list,
    ].join('\n') + `${onward}\nIn "finish", say in a sentence or two what was found and where it comes from.`,
    status: 'ok',
  };
}

export async function runImageSearch(
  config: Record<string, string>,
  ctx: ImageSearchContext,
): Promise<{ observation: string; status: 'ok' | 'error' }> {
  const query = (config.query ?? '').replace(/\s+/g, ' ').trim();
  if (!query) return { observation: 'ERROR: "query" is required.', status: 'error' };
  if (!ctx.searchImages) {
    return { observation: 'ERROR: Photos cannot be attached here. Answer in words, or with links from search.', status: 'error' };
  }
  if ((ctx.imageSearchCalls ?? 0) >= MAX_IMAGE_SEARCH_CALLS_PER_RUN) {
    return { observation: `ERROR: This answer already has the photos of ${MAX_IMAGE_SEARCH_CALLS_PER_RUN} image searches. Finish with them.`, status: 'error' };
  }
  ctx.imageSearchCalls = (ctx.imageSearchCalls ?? 0) + 1;
  try {
    return imageSearchObservation(query, await ctx.searchImages(query, readCount(config.count), ctx.signal));
  } catch (err) {
    if (err instanceof FlowAbortError) throw err;
    if (ctx.signal?.aborted) throw new FlowAbortError();
    const message = err instanceof Error ? err.message : String(err);
    sendLog(`⚠️ [Agent] image_search failed: ${message}`);
    if (err instanceof SerpChallengeError || err instanceof EngineBusyError) {
      return { observation: 'ERROR: The image search is refusing requests for now. Do not retry it in this run — tell the user photos could not be searched right now.', status: 'error' };
    }
    return { observation: `ERROR: The image search failed: ${message}. Tell the user no photos were attached.`, status: 'error' };
  }
}
