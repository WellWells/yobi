import { computeVerdictTier, VERDICT_I18N_KEYS, VERDICT_LABEL_EN } from '../shared/steamVerdict';
import { PLACE_PREVIEW_SCRIPT, placePhotosFromPreview } from './mapPlacePhotos';
import { placeFactsFromPreview, type PlaceFacts } from './mapPlaceFacts';
import { readHiddenMapsPage } from './mapsHiddenPage';

export function localizedVerdict(rating: string, total: string, langData: Record<string, string>): { verdict: string; tier: string } {
  const tier = computeVerdictTier(Number(rating), Number(total));
  if (tier < 0) return { verdict: '', tier: '' };
  const label = langData[VERDICT_I18N_KEYS[tier]] ?? VERDICT_LABEL_EN[tier] ?? '';
  return { verdict: label, tier: String(tier) };
}

export interface PlaceStats {
  rating: string;
  total: string;
  distribution: string;
  positive: string;
}

export interface PlacePage {
  stats: PlaceStats | null;
  photos: string[];
  facts?: PlaceFacts | null;
}

const NOTHING_READ: PlacePage = { stats: null, photos: [] };

export const STATS_EXTRACTION_SCRIPT = `(async () => {
  const parseNum = (s) => ((/[\\d][\\d,]*(?:\\.\\d+)?/.exec(s || '') || [''])[0]).replace(/,/g, '');
  const grab = () => {
    const all = [...document.querySelectorAll('[aria-label]')];
    const rIdx = all.findIndex((e) => /^\\s*[0-5][.,]\\d(\\s|$)/.test(e.getAttribute('aria-label') || ''));
    if (rIdx < 0) return null;
    const rating = parseNum(all[rIdx].getAttribute('aria-label'));
    const distribution = all.map((e) => (e.getAttribute('aria-label') || '').trim())
      .filter((l) => /[、,]/.test(l) && (l.match(/\\d[\\d,]*/g) || []).length >= 2 && /^[1-5]\\D/.test(l))
      .slice(0, 5)
      .map((l) => { const n = l.match(/\\d[\\d,]*/g) || []; return (n[n.length - 1] || '').replace(/,/g, ''); });
    const total = distribution.length === 5
      ? String(distribution.reduce((sum, c) => sum + (Number(c) || 0), 0))
      : '';
    if (!rating || !total) return null;
    return { rating, total, distribution };
  };
  const deadline = Date.now() + 9000;
  while (Date.now() < deadline) {
    const found = grab();
    if (found) return JSON.stringify(found);
    await new Promise((r) => setTimeout(r, 400));
  }
  return null;
})()`;

export function parsePlaceStats(raw: string | null): PlaceStats | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { rating?: unknown; total?: unknown; distribution?: unknown };
    const rating = typeof parsed.rating === 'string' ? parsed.rating : '';
    const total = typeof parsed.total === 'string' ? parsed.total : '';
    if (!rating || !total) return null;
    const dist = Array.isArray(parsed.distribution)
      ? parsed.distribution.filter((v): v is string => typeof v === 'string')
      : [];
    let distribution = '';
    let positive = '';
    if (dist.length === 5) {
      distribution = dist.map((count, i) => `${5 - i}★=${count}`).join(', ');
      const nums = dist.map((c) => Number(c) || 0);
      const sum = nums.reduce((a, b) => a + b, 0);
      if (sum > 0) positive = String(Math.round(((nums[0] + nums[1]) / sum) * 100));
    }
    return { rating, total, distribution, positive };
  } catch {
    return null;
  }
}

export function statsPageUrl(placeUrl: string): string {
  try {
    new URL(placeUrl);
  } catch {
    return placeUrl;
  }
  const hashAt = placeUrl.indexOf('#');
  const fragment = hashAt < 0 ? '' : placeUrl.slice(hashAt);
  const beforeHash = hashAt < 0 ? placeUrl : placeUrl.slice(0, hashAt);
  const queryAt = beforeHash.indexOf('?');
  const base = queryAt < 0 ? beforeHash : beforeHash.slice(0, queryAt);
  const query = queryAt < 0 ? '' : beforeHash.slice(queryAt + 1);
  const kept = query.split('&').filter((part) => part && part.split('=')[0].toLowerCase() !== 'hl');
  return `${base}?${[...kept, 'hl=en'].join('&')}${fragment}`;
}

export async function fetchPlaceStats(
  placeUrl: string,
  opts: { onLog?: (message: string) => void } = {},
): Promise<PlaceStats | null> {
  return (await fetchPlacePage(placeUrl, opts)).stats;
}

export async function fetchPlacePage(
  placeUrl: string,
  opts: { onLog?: (message: string) => void } = {},
): Promise<PlacePage> {
  const log = opts.onLog ?? (() => {});
  if (!placeUrl) return NOTHING_READ;

  return readHiddenMapsPage(statsPageUrl(placeUrl), NOTHING_READ, async (evaluate) => {
    const stats = parsePlaceStats(await evaluate(STATS_EXTRACTION_SCRIPT));
    if (stats) log(`Maps Reviews: overall ${stats.rating}★ from ${stats.total} reviews`);
    const preview = await evaluate(PLACE_PREVIEW_SCRIPT);
    const photos = placePhotosFromPreview(preview);
    const facts = placeFactsFromPreview(preview);
    if (photos.length > 0) log(`Maps Reviews: ${photos.length} place photo(s) found`);
    if (facts) log(`Maps Reviews: basic info read (${facts.hours.length > 0 ? 'with' : 'without'} opening hours)`);
    return { stats, photos, facts };
  }, () => log('Maps Reviews: gave up reading the overall rating (page never settled)'));
}
