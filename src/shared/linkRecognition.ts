import { LINK_SITE_ROWS } from './linkSites/rows';
import type { LinkSiteId, LinkSiteRow } from './linkSites/types';

export type LinkRecognitionTarget = 'maps' | 'sites' | LinkSiteId;

export interface LinkRecognitionPrefs {
  maps?: boolean;
  sitesOn?: boolean;
  sites?: Partial<Record<LinkSiteId, boolean>>;
}

export interface LinkRecognitionRegion {
  taiwan: boolean;
  chinese: boolean;
}

export interface LinkRecognitionSite {
  site: LinkSiteId;
  on: boolean;
}

export interface LinkRecognitionState {
  maps: boolean;
  sitesOn: boolean;
  sites: LinkRecognitionSite[];
}

export type LinkSiteFilter = (site: LinkSiteId) => boolean;

const SITE_IDS: ReadonlySet<string> = new Set(LINK_SITE_ROWS.map((row) => row.id));

function shownIn(row: LinkSiteRow, region: LinkRecognitionRegion): boolean {
  return row.region !== 'tw' || region.taiwan;
}

function defaultFor(row: LinkSiteRow, region: LinkRecognitionRegion): boolean {
  return row.region === 'tw' ? true : region.chinese;
}

export function resolveLinkRecognition(prefs: LinkRecognitionPrefs, region: LinkRecognitionRegion): LinkRecognitionState {
  return {
    maps: prefs.maps ?? true,
    sitesOn: prefs.sitesOn ?? true,
    sites: LINK_SITE_ROWS
      .filter((row) => shownIn(row, region))
      .map((row) => ({ site: row.id, on: prefs.sites?.[row.id] ?? defaultFor(row, region) })),
  };
}

export function linkSiteFilter(state: Pick<LinkRecognitionState, 'sites' | 'sitesOn'>): LinkSiteFilter {
  if (!state.sitesOn) return () => false;
  const on = new Set(state.sites.filter((entry) => entry.on).map((entry) => entry.site));
  return (site) => on.has(site);
}

function isLinkSiteId(value: unknown): value is LinkSiteId {
  return typeof value === 'string' && SITE_IDS.has(value);
}

export function normalizeLinkRecognition(raw: unknown): LinkRecognitionPrefs {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const source = raw as Record<string, unknown>;
  const prefs: LinkRecognitionPrefs = {};
  if (typeof source.maps === 'boolean') prefs.maps = source.maps;
  if (typeof source.sitesOn === 'boolean') prefs.sitesOn = source.sitesOn;
  const sites: Partial<Record<LinkSiteId, boolean>> = {};
  for (const row of LINK_SITE_ROWS) {
    const group = source[row.region === 'tw' ? 'taiwan' : 'media'];
    if (typeof group === 'boolean') sites[row.id] = group;
  }
  if (source.sites && typeof source.sites === 'object' && !Array.isArray(source.sites)) {
    for (const [site, on] of Object.entries(source.sites as Record<string, unknown>)) {
      if (isLinkSiteId(site) && typeof on === 'boolean') sites[site] = on;
    }
  }
  if (Object.keys(sites).length > 0) prefs.sites = sites;
  return prefs;
}

export function isLinkRecognitionTarget(value: unknown): value is LinkRecognitionTarget {
  return value === 'maps' || value === 'sites' || isLinkSiteId(value);
}

export function withLinkRecognition(prefs: LinkRecognitionPrefs, target: LinkRecognitionTarget, on: boolean): LinkRecognitionPrefs {
  if (target === 'maps') return { ...prefs, maps: on };
  if (target === 'sites') return { ...prefs, sitesOn: on };
  return { ...prefs, sites: { ...prefs.sites, [target]: on } };
}
