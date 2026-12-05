import { getLangCache, t } from '../../i18n';
import { searchQueryOf, siteLabel } from '../../../shared/linkSites/rows';
import type { VideoRef } from '../../../shared/linkSites/types';
import type { FlowButton } from '../../../shared/types';
import type { VideoSearchResult } from './videoSiteTypes';

const BOT_ROW = 5;

export function searchMenu(ref: VideoRef, found: readonly VideoSearchResult[], compact: boolean): { text: string; buttons: FlowButton[] } {
  const strings = getLangCache();
  const vars = { site: siteLabel(ref.site), query: searchQueryOf(ref) };
  if (found.length === 0) return { text: t(strings, 'ytdl.search.none', vars), buttons: [] };
  const header = t(strings, 'ytdl.search.results', { ...vars, count: String(found.length) });
  const lines = found.map((result, i) => `${i + 1}. ${result.title}`);
  const buttons = found.map((result, i): FlowButton => ({
    label: String(i + 1), input: result.url, ...(compact && i > 0 && i % BOT_ROW === 0 ? { rowStart: true } : {}),
  }));
  return { text: [header, ...lines].join('\n'), buttons };
}
