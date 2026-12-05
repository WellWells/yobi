import { LINK_SITE_ROWS, rowById } from './rows';
import type { LinkSiteId } from './types';

export type NonYoutubeSiteId = Exclude<LinkSiteId, 'youtube'>;
export type SiteChangedMap = Partial<Record<NonYoutubeSiteId, string>>;

export interface SiteChangedFlags {
  youtubeChangedAt?: string;
  siteChangedAt?: SiteChangedMap;
}

export function siteChangedAt(flags: SiteChangedFlags, site: LinkSiteId): string | undefined {
  return site === 'youtube' ? flags.youtubeChangedAt : flags.siteChangedAt?.[site];
}

export function anySiteChanged(flags: SiteChangedFlags): boolean {
  if (flags.youtubeChangedAt) return true;
  return Object.values(flags.siteChangedAt ?? {}).some(Boolean);
}

export interface PausedSite {
  site: LinkSiteId;
  label: string;
  at: string;
}

export function pausedSites(flags: SiteChangedFlags): PausedSite[] {
  return LINK_SITE_ROWS.flatMap((row) => {
    const at = siteChangedAt(flags, row.id);
    return at ? [{ site: row.id, label: row.label, at }] : [];
  });
}

export function markSiteChanged(flags: SiteChangedFlags, site: LinkSiteId, at: string): void {
  if (site === 'youtube') {
    flags.youtubeChangedAt = at;
    return;
  }
  flags.siteChangedAt = { ...flags.siteChangedAt, [site]: at };
}

export function clearSiteChanged(flags: SiteChangedFlags): void {
  flags.youtubeChangedAt = undefined;
  flags.siteChangedAt = undefined;
}

export function normalizeSiteChanged(raw: unknown): SiteChangedMap | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const map: SiteChangedMap = {};
  for (const [site, at] of Object.entries(raw)) {
    if (site === 'youtube' || !rowById(site) || typeof at !== 'string' || !at) continue;
    map[site as NonYoutubeSiteId] = at;
  }
  return Object.keys(map).length > 0 ? map : undefined;
}
