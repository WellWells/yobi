const WHOLE_MARKDOWN_LINK = /^\[[^\]]+\]\(([^)]+)\)$/;
const WHOLE_ANGLE_AUTOLINK = /^<(https?:\/\/[^>\s]+)>$/i;
const TRUNCATED_LINK_LABEL = /^\[(https?:\/\/[^\]\s]+)\]?$/i;

export function unwrapMarkdownLink(value: string): string {
  const trimmed = value.trim();
  const link = trimmed.match(WHOLE_MARKDOWN_LINK);
  if (link) return link[1].trim();
  const angle = trimmed.match(WHOLE_ANGLE_AUTOLINK);
  if (angle) return angle[1].trim();
  const truncated = trimmed.match(TRUNCATED_LINK_LABEL);
  if (truncated) return truncated[1].trim();
  return value;
}

const SELF_LINK = /\[([^\]\s]+)\]\((https?:\/\/[^)\s]+)\)/gi;

function bareUrl(text: string): string {
  return text.trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/+$/, '').toLowerCase();
}

export function unwrapSelfLinks(value: string): string {
  if (!value.includes('](')) return value;
  return value.replace(SELF_LINK, (whole, label: string, target: string) => (bareUrl(label) === bareUrl(target) ? target : whole));
}

export function unwrapSelfLinksDeep<T>(value: T): T {
  if (typeof value === 'string') return unwrapSelfLinks(value) as T;
  if (Array.isArray(value)) return value.map((item) => unwrapSelfLinksDeep(item)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, unwrapSelfLinksDeep(item)])) as T;
  }
  return value;
}
