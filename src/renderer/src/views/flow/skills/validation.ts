import { OUTPUT_KEY_RE } from '../../../../../shared/flowValidation';
import { parseAppStoreUrl } from '../../../../../shared/linkSites/appStoreLinks';
import { parsePlayUrl } from '../../../../../shared/linkSites/playLinks';
import { parseXHandle } from '../../../../../shared/xHandles';
import { matchPostLink, matchVideoRef } from '../../../../../shared/linkSites/rows';
import type { PostSiteId, VideoSiteId } from '../../../../../shared/linkSites/types';
import { DOWNLOAD_MENU, parseQualityToken } from '../../../../../shared/ytdl';
import { looksLikeWebUrl, parseJsonStringArray, splitUrlListText } from '../../../../../shared/urlRows';

const VAR_ONLY = /^\{\{[^}]+\}\}$/;
const VAR_FIRST = /^\{\{[^}]+\}\}/;
const HTTP = /^https?:\/\//i;

export function isValidUrlOrVar(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (VAR_FIRST.test(trimmed)) return true;
  return HTTP.test(trimmed);
}

export function isValidDownloadUrlOrVar(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed || trimmed.includes('{{')) return true;
  if (/\s/.test(trimmed)) return false;
  if (/^https:\/\/./i.test(trimmed)) return true;
  return !/^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) && /^[^/]+\.[^/]/.test(trimmed);
}

const MAIL_ADDRESS = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;

export function invalidMailRecipients(to: string): string[] {
  return to.split(/[,;]/).map((part) => part.trim()).filter(Boolean).filter((part) => {
    if (part.includes('{{')) return false;
    const angled = /<([^<>]+)>\s*$/.exec(part);
    return !MAIL_ADDRESS.test(angled ? angled[1]!.trim() : part);
  });
}

export function isValidUrlListOrVar(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.every((u) => typeof u === 'string' && isValidUrlOrVar(u));
      }
    } catch {
      return false;
    }
  }
  const parts = trimmed.split(/[\n\r,]+/).map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) return true;
  return parts.every((p) => isValidUrlOrVar(p));
}

export function firstUnreadableUrlLine(text: string): number | null {
  const rows = parseJsonStringArray(text.trim());
  if (rows) return rows.every((row) => VAR_ONLY.test(row.trim()) || looksLikeWebUrl(row.trim())) ? null : 1;
  const lines = text.split(/\r?\n/);
  for (const [index, raw] of lines.entries()) {
    const line = raw.trim();
    if (!line || line.includes('{{')) continue;
    if (!splitUrlListText(line).every((piece) => looksLikeWebUrl(piece))) return index + 1;
  }
  return null;
}

const YT_HANDLE = /^@[\w.-]+$/;

function isYoutubeChannelUrl(line: string): boolean {
  if (!HTTP.test(line)) return false;
  try {
    const host = new URL(line).hostname.toLowerCase();
    return host === 'youtube.com' || host.endsWith('.youtube.com');
  } catch {
    return false;
  }
}

export function firstBadYoutubeChannelLine(text: string): number {
  const lines = text.split(/\r?\n/);
  const index = lines.findIndex((raw) => {
    const line = raw.trim();
    return line !== '' && !VAR_ONLY.test(line) && !YT_HANDLE.test(line) && !isYoutubeChannelUrl(line);
  });
  return index + 1;
}

export function firstBadXAccountLine(text: string): number {
  const lines = text.split(/\r?\n/);
  const index = lines.findIndex((raw) => {
    const line = raw.trim();
    return line !== '' && !VAR_ONLY.test(line) && parseXHandle(line) === null;
  });
  return index + 1;
}

export function isValidXPostUrlOrVar(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed || VAR_ONLY.test(trimmed)) return true;
  const match = matchPostLink(trimmed);
  return match !== null && match.prompt === '' && !STORE_SITES.has(match.ref.site);
}

const STORE_SITES: ReadonlySet<PostSiteId> = new Set(['appstore', 'googleplay']);

export function isAppStoreLink(url: string): boolean {
  return parseAppStoreUrl(url.trim()) !== null || parsePlayUrl(url.trim()) !== null;
}

export function isValidJsonObjectOrEmpty(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (VAR_ONLY.test(trimmed)) return true;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed);
  } catch {
    return trimmed.includes('{{');
  }
}

export function isValidVideoUrlOrVar(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed || trimmed.includes('{{')) return true;
  return matchVideoRef(trimmed) !== null;
}

export function isValidDownloadQuality(quality: string): boolean {
  const trimmed = quality.trim();
  if (!trimmed || trimmed.includes('{{')) return true;
  const parsed = parseQualityToken(trimmed);
  return parsed !== null && parsed !== 'summary' && parsed !== DOWNLOAD_MENU;
}

export function videoSiteOf(url: string): VideoSiteId | null {
  const trimmed = url.trim();
  if (!trimmed || trimmed.includes('{{')) return null;
  return matchVideoRef(trimmed)?.site ?? null;
}

export function postSiteOf(url: string): PostSiteId | null {
  const trimmed = url.trim();
  if (!trimmed || trimmed.includes('{{')) return null;
  return matchPostLink(trimmed)?.ref.site ?? null;
}

export type OutputKeyError = 'format' | 'duplicate' | null;

export function validateOutputKey(key: string, siblingKeys: string[]): OutputKeyError {
  const trimmed = key.trim();
  if (!OUTPUT_KEY_RE.test(trimmed)) return 'format';
  if (siblingKeys.includes(trimmed)) return 'duplicate';
  return null;
}
