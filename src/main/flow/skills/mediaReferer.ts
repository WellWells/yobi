const REFERERS: ReadonlyArray<{ host: RegExp; referer: string }> = [
  { host: /(?:^|\.)doubanio\.com$/i, referer: 'https://m.douban.com/' },
  { host: /^player\.odycdn\.com$/i, referer: 'https://odysee.com/' },
];

export function mediaReferer(url: string): string | null {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return null;
  }
  return REFERERS.find((entry) => entry.host.test(host))?.referer ?? null;
}

export function mediaHeaders(url: string, headers?: Record<string, string>): { headers?: Record<string, string> } {
  if (headers) return { headers };
  const referer = mediaReferer(url);
  return referer ? { headers: { Referer: referer } } : {};
}
