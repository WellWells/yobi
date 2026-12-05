import { ensureHttpScheme } from '../../urlParser';
import { isFetchableWebUrl } from '../../../shared/webUrl';
import { looksLikeWebUrl, parseJsonStringArray, splitUrlListText } from '../../../shared/urlRows';

function isListedWebUrl(candidate: string): boolean {
  return isFetchableWebUrl(candidate) && looksLikeWebUrl(candidate);
}

export function parseWebUrlList(raw: string, preservePositions = false): string[] | null {
  const rows = parseJsonStringArray(raw);
  if (rows) {
    const candidates = rows.map((u) => ensureHttpScheme(u));
    return preservePositions ? candidates : candidates.filter(isListedWebUrl);
  }
  const pieces = splitUrlListText(raw);
  if (pieces.length < 2) return null;
  return pieces.map((s) => ensureHttpScheme(s)).filter(isListedWebUrl);
}

export function parseWebUrls(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const list = parseWebUrlList(trimmed);
  if (list) return [...new Set(list)];
  const single = ensureHttpScheme(trimmed);
  return single && isFetchableWebUrl(single) ? [single] : [];
}
