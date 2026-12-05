import { dropTrackingParams } from '../../shared/trackingParams';
import type { SerpHit } from './types';

const RRF_K = 60;

const WIKIPEDIA_HOST = /^([a-z-]+)\.(?:m\.)?wikipedia\.org$/;
const WIKIPEDIA_VARIANT_PATH = /^\/[a-z]{2,3}(?:-[a-z]+)+\//;

export function hitKey(url: string): string {
  try {
    const u = new URL(url);
    dropTrackingParams(u);
    let host = u.hostname.toLowerCase().replace(/^www\./, '');
    let path = u.pathname.replace(/\/+$/, '');
    const wiki = WIKIPEDIA_HOST.exec(host);
    if (wiki) {
      host = `${wiki[1]}.wikipedia.org`;
      path = path.replace(WIKIPEDIA_VARIANT_PATH, '/wiki/');
    }
    return `${host}${path}${u.search}`;
  } catch {
    return url;
  }
}

function mergeHit(kept: SerpHit, other: SerpHit): SerpHit {
  const snippet = (other.snippet?.length ?? 0) > (kept.snippet?.length ?? 0) ? other.snippet : kept.snippet;
  const date = kept.date ?? other.date;
  return { title: kept.title, url: kept.url, ...(snippet ? { snippet } : {}), ...(date ? { date } : {}) };
}

export function fuseRankings(lists: readonly SerpHit[][]): SerpHit[] {
  const merged = new Map<string, { hit: SerpHit; score: number; first: number }>();
  for (const list of lists) {
    list.forEach((hit, rank) => {
      const key = hitKey(hit.url);
      const gain = 1 / (RRF_K + rank + 1);
      const entry = merged.get(key);
      if (entry) {
        entry.score += gain;
        entry.hit = mergeHit(entry.hit, hit);
      } else {
        merged.set(key, { hit, score: gain, first: merged.size });
      }
    });
  }
  return [...merged.values()]
    .sort((a, b) => b.score - a.score || a.first - b.first)
    .map((entry) => entry.hit);
}
