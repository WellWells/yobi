import { fetchMapReviews, SORT_ORDER, type MapReviewSort } from '../../mapReviews';
import { fetchPlacePage, localizedVerdict } from '../../mapPlaceStats';
import { sendLog } from '../../helpers';
import { askerLocale, askerStrings } from '../../askerLanguage';

const DEFAULT_COUNT = 100;
const MIN_COUNT = 10;
const MAX_COUNT = 300;

export async function execGmapReviews(skillConfig: Record<string, string>, signal?: AbortSignal): Promise<string> {
  const url = (skillConfig.url ?? '').trim();
  if (!url) {
    sendLog('🗺️ [Flow] Maps Reviews: empty URL — returning []');
    return '[]';
  }

  const sortRaw = (skillConfig.sort ?? 'mixed').trim();
  const sort: MapReviewSort | 'mixed' = sortRaw in SORT_ORDER ? (sortRaw as MapReviewSort) : 'mixed';
  const parsed = Number.parseInt(skillConfig.count ?? '', 10);
  const count = Number.isFinite(parsed) ? Math.min(Math.max(parsed, MIN_COUNT), MAX_COUNT) : DEFAULT_COUNT;

  sendLog(`🗺️ [Flow] Maps Reviews step — ${url} (sort=${sort}, count=${count})`);
  try {
    const result = await fetchMapReviews(url, {
      sort,
      count,
      hl: askerLocale(),
      onLog: (message) => sendLog(`🗺️ [Flow] Maps Reviews: ${message}`),
      signal,
    });
    sendLog(`🗺️ [Flow] Maps Reviews: ${result.reviews.length} review(s) fetched`);

    const page = await fetchPlacePage(result.placeUrl, {
      placeId: result.placeId,
      onLog: (message) => sendLog(`🗺️ [Flow] ${message}`),
      signal,
    }).catch(() => null);
    signal?.throwIfAborted();
    const stats = page?.stats;

    const { verdict, tier } = localizedVerdict(stats?.rating ?? '', stats?.total ?? '', askerStrings());

    return JSON.stringify({
      output: JSON.stringify(result.reviews),
      place: result.place || (page?.name ?? ''),
      rating: stats?.rating ?? '',
      total: stats?.total ?? '',
      distribution: stats?.distribution ?? '',
      positive: stats?.positive ?? '',
      verdict,
      tier,
    });
  } catch (err) {
    signal?.throwIfAborted();
    const message = err instanceof Error ? err.message : String(err);
    sendLog(`⚠️ [Flow] Maps Reviews failed: ${message}`);
    return '[]';
  }
}
