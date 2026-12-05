import { SITE_CONNECTOR_ROWS, siteConnectorServerId } from '../shared/siteConnectors';
import type { SiteConnectorSite } from '../shared/siteConnectors';
import { BILIBILI_NOTES } from './flow/agent/connectors/bilibiliContract';
import { FACEBOOK_NOTES } from './flow/agent/connectors/facebookContract';
import { INSTAGRAM_NOTES } from './flow/agent/connectors/instagramContract';
import { NETFLIX_NOTES } from './flow/agent/connectors/netflixContract';
import { THREADS_NOTES } from './flow/agent/connectors/threadsContract';
import { ZHIHU_NOTES } from './flow/agent/connectors/zhihuContract';
import type { InProcessConnection } from './mcp/inProcessServer';

export interface SiteConnectorRuntime {
  connect: (clientName: string, clientVersion: string) => Promise<InProcessConnection>;
  notes: string;
}

export const BUILTIN_SITE_CONNECTORS: Readonly<Record<SiteConnectorSite, SiteConnectorRuntime>> = {
  instagram: {
    connect: async (name, version) => (await import('./instagram/instagramConnection')).connectInstagramMcp(name, version),
    notes: INSTAGRAM_NOTES,
  },
  facebook: {
    connect: async (name, version) => (await import('./facebook/facebookConnection')).connectFacebookMcp(name, version),
    notes: FACEBOOK_NOTES,
  },
  bilibili: {
    connect: async (name, version) => (await import('./bilibili/bilibiliConnection')).connectBilibiliMcp(name, version),
    notes: BILIBILI_NOTES,
  },
  threads: {
    connect: async (name, version) => (await import('./threads/threadsConnection')).connectThreadsMcp(name, version),
    notes: THREADS_NOTES,
  },
  netflix: {
    connect: async (name, version) => (await import('./netflix/netflixConnection')).connectNetflixMcp(name, version),
    notes: NETFLIX_NOTES,
  },
  zhihu: {
    connect: async (name, version) => (await import('./zhihu/zhihuConnection')).connectZhihuMcp(name, version),
    notes: ZHIHU_NOTES,
  },
};

export function bySiteConnectorId<T>(value: (runtime: SiteConnectorRuntime) => T): Record<string, T> {
  return Object.fromEntries(
    SITE_CONNECTOR_ROWS.map((row) => [siteConnectorServerId(row.site), value(BUILTIN_SITE_CONNECTORS[row.site])]),
  );
}
