import { DEFAULT_LINK_ANALYSIS, isByokTargetUrl } from '../shared/types';
import { MEMORY_TOTAL_MAX_CHARS } from '../shared/userMemory';
import type { MapPlaceRef } from '../shared/conversationDoc';
import {
  MAP_REPORT_PROMPT_TOO_LONG, appleListingPrompt, mapPlaceReference, mapReviewsPrompt, type MapReviewsRefs, type PlaceBasics,
} from '../shared/mapReviewsPrompt';
import { measureFor, promptCapFor } from './chat/conversationContext';
import { config } from './config';
import { sendLog } from './helpers';
import { appleListingLines, isAppleMapsUrl, type ApplePlace } from './appleMaps';
import { lookUpApplePlace } from './appleMapsLookup';
import { loadPlaceData, type PlaceData } from './mapPlaceCache';
import { listingLines } from './mapPlaceFacts';
import { localizedVerdict } from './mapPlaceStats';
import { fitReviews } from './mapReviewsFit';
import { fillTemplate } from '../shared/fillTemplate';
import { resolveAnalysisTarget } from './linkAnalysis';
import { askerLocale, askerStrings } from './askerLanguage';

const INSTRUCTION_SLACK = 2_000;

export function instructionReserve(measure: (text: string) => number): number {
  const customInstructions = config.promptPreferences.customInstructions ?? '';
  return measure('字'.repeat(MEMORY_TOTAL_MAX_CHARS)) + measure(customInstructions) + INSTRUCTION_SLACK;
}

export interface MapsPromptContext {
  langData: Record<string, string>;
  targetUrl: string;
  onLog: (message: string) => void;
  preserveTarget?: boolean;
  withPhotos?: boolean;
  signal?: AbortSignal;
}

export interface MapsPrompt {
  prompt: string;
  displayPrompt: string;
  title?: string;
  map?: MapPlaceRef;
  forceProviderUrl?: string;
  placePhotos?: string[];
}

interface FittedPrompt {
  text: string;
  kept: number;
}

function basicsOf(data: PlaceData, apple: ApplePlace | null): PlaceBasics {
  return { google: listingLines(data.facts ?? {}), apple: apple ? appleListingLines(apple) : [] };
}

function fitPlacePrompt(
  data: PlaceData,
  place: string,
  langData: Record<string, string>,
  build: (refs: MapReviewsRefs) => string,
  limit: number,
  measure: (text: string) => number,
  apple: ApplePlace | null = null,
): FittedPrompt {
  const { verdict } = localizedVerdict(data.stats?.rating ?? '', data.stats?.total ?? '', langData);
  const basics = basicsOf(data, apple);
  const refsWith = (reviews: string): MapReviewsRefs => ({
    place,
    reviews,
    rating: data.stats?.rating ?? '',
    total: data.stats?.total ?? '',
    positive: data.stats?.positive ?? '',
    distribution: data.stats?.distribution ?? '',
    verdict,
    basics,
  });
  const room = limit - measure(build(refsWith('[]'))) + measure('[]');
  let reviews = fitReviews(data.reviews, room, measure);
  let text = build(refsWith(JSON.stringify(reviews)));
  if (reviews.length > 0 && measure(text) > limit) {
    let lower = 0;
    let upper = measure(JSON.stringify(reviews)) - 1;
    reviews = [];
    text = build(refsWith('[]'));
    while (lower <= upper) {
      const budget = Math.floor((lower + upper) / 2);
      const candidate = fitReviews(data.reviews, budget, measure);
      const prompt = build(refsWith(JSON.stringify(candidate)));
      if (measure(prompt) > limit) {
        upper = budget - 1;
        continue;
      }
      reviews = candidate;
      text = prompt;
      lower = budget + 1;
    }
  }
  return { text, kept: reviews.length };
}

export function shownPhotos(photos: readonly string[], question = ''): string[] {
  const prefs = { ...DEFAULT_LINK_ANALYSIS, ...config.linkAnalysis };
  return question || !prefs.mapsPhotos ? [] : photos.slice(0, prefs.mapsPhotoCount);
}

export function firstTurnLimit(targetUrl: string, measure: (text: string) => number): number {
  const cap = isByokTargetUrl(targetUrl) ? config.byokContextBudgetChars : promptCapFor(targetUrl);
  return cap - instructionReserve(measure);
}

function appleListingOnly(apple: ApplePlace, question: string, ctx: MapsPromptContext): MapsPrompt {
  const place = apple.name || apple.address;
  ctx.onLog('🗺️ No review sample for this Apple Maps place — sending its listing');
  const displayPrompt = question
    ? fillTemplate(ctx.langData['mapReviews.displayQuestion'] ?? '{{place}}: {{question}}', { place, question })
    : fillTemplate(ctx.langData['mapReviews.displayApple'] ?? 'Apple Maps place: {{place}}', { place });
  return {
    prompt: appleListingPrompt(place, appleListingLines(apple), askerLocale(), question),
    displayPrompt,
    title: place,
  };
}

export async function resolveMapsPrompt(url: string, question: string, ctx: MapsPromptContext): Promise<MapsPrompt | null> {
  const { langData } = ctx;
  const targetUrl = ctx.preserveTarget ? ctx.targetUrl : resolveAnalysisTarget('maps', ctx.targetUrl);
  const onLog = (message: string): void => ctx.onLog(`🗺️ ${message}`);
  let apple: ApplePlace | null = null;

  try {
    let placeUrl = url;
    if (isAppleMapsUrl(url)) {
      ctx.onLog(langData['mapReviews.log.apple'] ?? '🗺️ Apple Maps place detected — finding it on Google Maps...');
      const lookup = await lookUpApplePlace(url, askerLocale(), onLog, ctx.signal);
      apple = lookup.apple;
      if (!lookup.google) return appleListingOnly(apple, question, ctx);
      placeUrl = lookup.google.url;
    }
    ctx.onLog(langData['mapReviews.log.fetching'] ?? '🗺️ Google Maps place detected — fetching reviews...');
    const data = await loadPlaceData(placeUrl, { hl: askerLocale(), onLog, signal: ctx.signal });
    if (data.reviews.length === 0) return apple ? appleListingOnly(apple, question, ctx) : null;

    const place = data.place || placeUrl;
    const measure = measureFor(targetUrl);
    const { text: prompt, kept } = fitPlacePrompt(
      data,
      place,
      langData,
      (refs) => mapReviewsPrompt(refs, askerLocale(), question, config.linkAnalysis?.mapsPrompt),
      firstTurnLimit(targetUrl, measure),
      measure,
      apple,
    );
    if (kept === 0) {
      if (config.linkAnalysis?.mapsPrompt.trim()) throw new Error(MAP_REPORT_PROMPT_TOO_LONG);
      ctx.onLog('🗺️ Not a single review fits this model\'s input limit — sending the message as typed');
      return null;
    }
    if (kept < data.reviews.length) {
      ctx.onLog(`🗺️ ${kept} of ${data.reviews.length} reviews fit this model's input limit`);
    }
    ctx.onLog(fillTemplate(langData['mapReviews.log.done'] ?? '🗺️ {{count}} reviews fetched — wrapping analysis prompt...', { count: String(kept) }));

    const displayPrompt = question
      ? fillTemplate(langData['mapReviews.displayQuestion'] ?? '{{place}}: {{question}}', { place, question })
      : fillTemplate(langData['mapReviews.displayPrompt'] ?? 'Google Maps review analysis: {{place}}', { place });
    const title = data.place
      ? fillTemplate(langData['mapReviews.title'] ?? 'Reviews: {{place}}', { place: data.place })
      : undefined;
    const photos = ctx.withPhotos === false ? [] : shownPhotos(data.photos, question);
    return {
      prompt, displayPrompt, title, map: { url: data.placeUrl, place: data.place },
      ...(targetUrl !== ctx.targetUrl ? { forceProviderUrl: targetUrl } : {}),
      ...(photos.length > 0 ? { placePhotos: photos } : {}),
    };
  } catch (err) {
    ctx.signal?.throwIfAborted();
    if (err instanceof Error && err.message === MAP_REPORT_PROMPT_TOO_LONG) throw err;
    const errMsg = err instanceof Error ? err.message : String(err);
    if (apple) {
      ctx.onLog(`🗺️ Maps reviews fetch failed: ${errMsg} — sending the Apple Maps listing`);
      return appleListingOnly(apple, question, ctx);
    }
    const fallback = question ? 'sending the message as typed' : 'falling back to page fetch';
    ctx.onLog(`🗺️ Maps reviews fetch failed: ${errMsg} — ${fallback}`);
    return null;
  }
}

export async function buildPlaceContext(
  ref: MapPlaceRef,
  limit: number,
  measure: (text: string) => number,
  signal?: AbortSignal,
): Promise<string> {
  try {
    const data = await loadPlaceData(ref.url, { hl: askerLocale(), onLog: (message) => sendLog(`🗺️ ${message}`), signal });
    const place = data.place || ref.place || ref.url;
    if (data.reviews.length === 0) return '';
    const { text, kept } = fitPlacePrompt(data, place, askerStrings(), mapPlaceReference, limit, measure);
    if (kept === 0) return '';
    sendLog(`🗺️ Re-attached ${kept} review(s) of "${place}" to this follow-up`);
    return text;
  } catch (err) {
    if (signal?.aborted) return '';
    const errMsg = err instanceof Error ? err.message : String(err);
    sendLog(`🗺️ Could not re-attach the reviews of "${ref.place || ref.url}": ${errMsg} — sending the message without them`);
    return '';
  }
}
