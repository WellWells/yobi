const HOST = 'ithelp.ithome.com.tw';
const PATH = /^\/(articles|questions)\/(\d{1,12})\/?$/;

export type IthelpKind = 'article' | 'question';

export interface IthelpLink {
  id: string;
  author: string;
  url: string;
  kind: IthelpKind;
  number: string;
}

export function parseIthelpUrl(raw: string): IthelpLink | null {
  const trimmed = raw.trim();
  if (!/ithelp\.ithome\.com\.tw\//i.test(trimmed)) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port || url.hostname !== HOST) return null;
  const found = PATH.exec(url.pathname);
  if (!found) return null;
  const kind: IthelpKind = found[1] === 'articles' ? 'article' : 'question';
  const number = found[2];
  return { id: `${kind}-${number}`, author: '', url: `https://${HOST}/${found[1]}/${number}`, kind, number };
}

export function isIthelpHost(host: string): boolean {
  return host.toLowerCase() === HOST;
}
