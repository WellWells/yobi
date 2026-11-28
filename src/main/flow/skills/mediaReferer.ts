/*
 * Picture hosts that answer a request only with their own site's `Referer`. Such a picture is one
 * only Yobi fetches: its address alone is refused (403) to LINE's servers and to a model.
 */

const REFERERS: ReadonlyArray<{ host: RegExp; referer: string }> = [
  { host: /(?:^|\.)doubanio\.com$/i, referer: 'https://m.douban.com/' },
  { host: /^player\.odycdn\.com$/i, referer: 'https://odysee.com/' },
];

/** The `Referer` a media address needs; null for one anyone may fetch. */
export function mediaReferer(url: string): string | null {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return null;
  }
  return REFERERS.find((entry) => entry.host.test(host))?.referer ?? null;
}

/** The headers a media request goes out with: the version's own, else the host's `Referer`. */
export function mediaHeaders(url: string, headers?: Record<string, string>): { headers?: Record<string, string> } {
  if (headers) return { headers };
  const referer = mediaReferer(url);
  return referer ? { headers: { Referer: referer } } : {};
}
