import { negatedBefore } from './intentText';

const HANDLE_RE = /^[A-Za-z0-9_]{1,15}$/;

const X_HOSTS: ReadonlySet<string> = new Set(['x.com', 'www.x.com', 'mobile.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com']);

const X_POST_MIRROR_HOSTS: ReadonlySet<string> = new Set(
  ['fixupx.com', 'fixvx.com', 'vxtwitter.com', 'fxtwitter.com', 'vstwitter.com'].flatMap((host) => [host, `www.${host}`]),
);

const RESERVED_PATHS = new Set(['home', 'explore', 'search', 'i', 'settings', 'notifications', 'messages', 'compose', 'login', 'logout', 'signup', 'tos', 'privacy']);

function xUrl(raw: string, hosts: ReadonlySet<string> = X_HOSTS): URL | null {
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(withScheme);
    return hosts.has(url.hostname.toLowerCase()) ? url : null;
  } catch {
    return null;
  }
}

function xPostUrl(raw: string): URL | null {
  return xUrl(raw) ?? xUrl(raw, X_POST_MIRROR_HOSTS);
}

export const X_POST_HOST_HINT = /(?:^|[./])(?:x|twitter|fixupx|fixvx|vxtwitter|fxtwitter|vstwitter)\.com\//i;

export function parseXHandle(entry: string): string | null {
  const raw = entry.trim();
  if (!raw) return null;
  const bare = raw.startsWith('@') ? raw.slice(1) : raw;
  if (HANDLE_RE.test(bare)) return bare;
  if (!/[./]/.test(raw)) return null;
  const url = xUrl(raw);
  const first = url?.pathname.split('/').filter(Boolean)[0] ?? '';
  if (!HANDLE_RE.test(first) || RESERVED_PATHS.has(first.toLowerCase())) return null;
  return first;
}

const BARE_X = /(?<![A-Za-z0-9]\s*)X(?![A-Za-z0-9])/g;

const NOT_THE_PLATFORM_AFTER = /^\s*(?:光|軸|轴|世代|射線|射线|戰警|战警|檔案|档案|的值|[=＝]|上(?:市|線|线|架|映|方|下|標|标|限|升|漲|涨|色|連續|连续|可微|可積|可积|有界|收斂|收敛|定義|定义|單調|单调|一致|面的(?:小)?(?:圖示|图示|圖標|图标|按鈕|按钮|icon)))/i;

const EITHER_WAY_AFTER = /^\s*上(?:半|次|一|傳|传)/;
const ON_BEFORE = /在\s*$/;

const NOT_THE_PLATFORM_BEFORE = /(?:集合|區間|区间|空間|空间|拓撲|拓扑|定義域|定义域|值域|子集|移到|移至|滑到|拖到|指到|點|点|按)\s*$/;

const ON_X_AFTER = /^\s*上/;

const ON_X = /(?<![A-Za-z0-9_])[Oo]n\s+X(?![A-Za-z0-9_-])(?!\s+(?:axis|axes|ray|rays|coordinate|button|icon)(?![a-z]))(?!\s+to\s+(?:close|dismiss|exit|cancel|quit)(?![a-z]))/g;
const POINTED_AT = /(?<![a-z])(?:click|clicking|clicked|tap|tapping|tapped|press|pressing|pressed|hit|hover|hovering)\s+$/i;

const LOOKUP_INTENT = /搜尋|搜索|搜|查|找|最新|貼文|帖子|發文|发文|文章|動態|动态|帳號|账号|消息|新聞|新闻|說了|说了|講了|讲了|那則|那则|那篇|討論|讨论|罵|骂|\b(?:post|posts|tweet|tweets|search|latest|news|account|said)\b/i;

export function mentionsXPlatform(text: string): boolean {
  for (const match of text.matchAll(ON_X)) {
    const index = match.index ?? 0;
    if (POINTED_AT.test(text.slice(0, index))) continue;
    if (!negatedBefore(text, index)) return true;
  }
  const lookup = LOOKUP_INTENT.test(text);
  for (const match of text.matchAll(BARE_X)) {
    const index = match.index ?? 0;
    const after = text.slice(index + 1);
    const before = text.slice(0, index);
    if (NOT_THE_PLATFORM_AFTER.test(after) || NOT_THE_PLATFORM_BEFORE.test(before)) continue;
    if (EITHER_WAY_AFTER.test(after) && !lookup && !ON_BEFORE.test(before)) continue;
    if (negatedBefore(text, index)) continue;
    if (lookup || ON_X_AFTER.test(after)) return true;
  }
  return false;
}

export function splitXAccountLines(text: string): string[] {
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

export function parseXPostUrl(raw: string): { author: string; id: string } | null {
  const url = xPostUrl(raw.trim());
  if (!url) return null;
  const match = /^\/(?:([A-Za-z0-9_]{1,15})|i(?:\/web)?)\/status(?:es)?\/(\d{1,25})/.exec(url.pathname);
  if (!match) return null;
  const author = match[1] ?? '';
  return { author: author.toLowerCase() === 'i' ? '' : author, id: match[2] };
}
