interface SiteConnectorBase {
  readonly site: string;
  readonly label: string;
  readonly flag: string;
  readonly keywords: readonly string[];
  readonly loginUrl: string;
  readonly hex: string;
  readonly keys: {
    readonly title: string;
    readonly desc: string;
    readonly toggle: string;
    readonly signedIn: string;
    readonly signedOut: string;
  };
}

export interface PartitionSignInRow extends SiteConnectorBase {
  readonly partition: string;
  readonly cookieUrl: string;
  readonly sessionCookie: string;
}

export interface BrowserSignInRow extends SiteConnectorBase {
  readonly signIn: 'browser';
  readonly signedInProbe: string;
  readonly profileKeys: {
    readonly signedInAs: string;
    readonly switchProfile: string;
    readonly issues: Readonly<Record<BrowserSignInIssue, string>>;
  };
}

export type BrowserSignInIssue = 'pickProfile' | 'drmMissing' | 'pinLocked';

export type SiteConnectorRow = PartitionSignInRow | BrowserSignInRow;

export const SITE_CONNECTOR_ROWS = [
  {
    site: 'instagram',
    label: 'Instagram',
    flag: 'instagramConnectorEnabled',
    keywords: ['IG', 'instagram.com', '限時動態', '限时动态'],
    partition: 'persist:instagram',
    loginUrl: 'https://www.instagram.com/accounts/login/',
    cookieUrl: 'https://www.instagram.com/',
    sessionCookie: 'sessionid',
    hex: '#FF0069',
    keys: {
      title: 'settings.mcp.instagram.title',
      desc: 'settings.mcp.instagram.desc',
      toggle: 'settings.mcp.instagram.toggle',
      signedIn: 'settings.mcp.instagram.signedIn',
      signedOut: 'settings.mcp.instagram.signedOut',
    },
  },
  {
    site: 'facebook',
    label: 'Facebook',
    flag: 'facebookConnectorEnabled',
    keywords: ['FB', 'facebook.com', 'fb.watch', '臉書', '脸书'],
    partition: 'persist:facebook',
    loginUrl: 'https://www.facebook.com/login/',
    cookieUrl: 'https://www.facebook.com/',
    sessionCookie: 'c_user',
    hex: '#0866FF',
    keys: {
      title: 'settings.mcp.facebook.title',
      desc: 'settings.mcp.facebook.desc',
      toggle: 'settings.mcp.facebook.toggle',
      signedIn: 'settings.mcp.facebook.signedIn',
      signedOut: 'settings.mcp.facebook.signedOut',
    },
  },
  {
    site: 'bilibili',
    label: 'bilibili',
    flag: 'bilibiliConnectorEnabled',
    keywords: ['B站', 'b23.tv', '哔哩哔哩', '嗶哩嗶哩'],
    partition: 'persist:bilibili',
    loginUrl: 'https://passport.bilibili.com/login',
    cookieUrl: 'https://www.bilibili.com/',
    sessionCookie: 'SESSDATA',
    hex: '#00A1D6',
    keys: {
      title: 'settings.mcp.bilibili.title',
      desc: 'settings.mcp.bilibili.desc',
      toggle: 'settings.mcp.bilibili.toggle',
      signedIn: 'settings.mcp.bilibili.signedIn',
      signedOut: 'settings.mcp.bilibili.signedOut',
    },
  },
  {
    site: 'threads',
    label: 'Threads',
    flag: 'threadsConnectorEnabled',
    keywords: ['threads.com', 'threads.net'],
    partition: 'persist:threads',
    loginUrl: 'https://www.threads.com/login',
    cookieUrl: 'https://www.threads.com/',
    sessionCookie: 'sessionid',
    hex: '#000000',
    keys: {
      title: 'settings.mcp.threads.title',
      desc: 'settings.mcp.threads.desc',
      toggle: 'settings.mcp.threads.toggle',
      signedIn: 'settings.mcp.threads.signedIn',
      signedOut: 'settings.mcp.threads.signedOut',
    },
  },
  {
    site: 'netflix',
    label: 'Netflix',
    flag: 'netflixConnectorEnabled',
    keywords: ['netflix.com'],
    signIn: 'browser',
    loginUrl: 'https://www.netflix.com/login',
    signedInProbe: 'https://www.netflix.com/nq/website/memberapi/release/metadata?movieid=70196252',
    hex: '#E50914',
    keys: {
      title: 'settings.mcp.netflix.title',
      desc: 'settings.mcp.netflix.desc',
      toggle: 'settings.mcp.netflix.toggle',
      signedIn: 'settings.mcp.netflix.signedIn',
      signedOut: 'settings.mcp.netflix.signedOut',
    },
    profileKeys: {
      signedInAs: 'settings.mcp.netflix.signedInAs',
      switchProfile: 'settings.mcp.netflix.switchProfile',
      issues: {
        pickProfile: 'settings.mcp.netflix.issue.pickProfile',
        drmMissing: 'settings.mcp.netflix.issue.drmMissing',
        pinLocked: 'settings.mcp.netflix.issue.pinLocked',
      },
    },
  },
  {
    site: 'zhihu',
    label: 'Zhihu',
    flag: 'zhihuConnectorEnabled',
    keywords: ['知乎', 'zhihu.com'],
    partition: 'persist:zhihu',
    loginUrl: 'https://www.zhihu.com/signin',
    cookieUrl: 'https://www.zhihu.com/',
    sessionCookie: 'z_c0',
    hex: '#0084FF',
    keys: {
      title: 'settings.mcp.zhihu.title',
      desc: 'settings.mcp.zhihu.desc',
      toggle: 'settings.mcp.zhihu.toggle',
      signedIn: 'settings.mcp.zhihu.signedIn',
      signedOut: 'settings.mcp.zhihu.signedOut',
    },
  },
] as const satisfies readonly SiteConnectorRow[];

export type SiteConnector = (typeof SITE_CONNECTOR_ROWS)[number];
export type SiteConnectorSite = SiteConnector['site'];
export type SiteConnectorFlag = SiteConnector['flag'];

export function siteConnectorServerId<S extends SiteConnectorSite>(site: S): `builtin-${S}` {
  return `builtin-${site}`;
}

export function siteConnectorUrl(site: SiteConnectorSite): string {
  return `builtin://${site}`;
}

export function bySite<T>(value: (row: SiteConnector) => T): Record<SiteConnectorSite, T> {
  return Object.fromEntries(SITE_CONNECTOR_ROWS.map((row) => [row.site, value(row)])) as Record<SiteConnectorSite, T>;
}

export function bySiteFlag<T>(value: (row: SiteConnector) => T): Record<SiteConnectorFlag, T> {
  return Object.fromEntries(SITE_CONNECTOR_ROWS.map((row) => [row.flag, value(row)])) as Record<SiteConnectorFlag, T>;
}

export function isSiteConnectorUrl(url: string): boolean {
  const target = (url ?? '').trim().toLowerCase();
  return SITE_CONNECTOR_ROWS.some((row) => siteConnectorUrl(row.site) === target);
}
