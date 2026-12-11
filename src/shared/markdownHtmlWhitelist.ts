export const INLINE_HTML_TAGS: ReadonlySet<string> = new Set(['kbd', 'sub', 'sup', 'mark', 'u', 'ins', 's']);

export const BLOCK_HTML_TAGS: ReadonlySet<string> = new Set(['details', 'summary']);

const BARE_TAG = /^<(\/?)([a-zA-Z]+)\s*>$/;
const BR_TAG = /^<br\s*\/?>$/i;
const ANY_TAG = /<!--[\s\S]*?-->|<[^<>]*>/g;
const COMMENT = /^<!--[\s\S]*?-->$/;
const ONLY_COMMENTS = /^\s*(?:<!--(?:(?!-->)[\s\S])*-->\s*)+$/;

export interface BareTag {
  name: string;
  closing: boolean;
}

export function parseBareTag(raw: string): BareTag | null {
  const match = BARE_TAG.exec(raw.trim());
  if (!match) return null;
  return { name: match[2].toLowerCase(), closing: match[1] === '/' };
}

export function isBreakTag(raw: string): boolean {
  return BR_TAG.test(raw.trim());
}

export function isOnlyHtmlComments(raw: string): boolean {
  return ONLY_COMMENTS.test(raw);
}

function isAllowedTag(tag: string): boolean {
  if (COMMENT.test(tag) || isBreakTag(tag)) return true;
  const bare = parseBareTag(tag);
  return bare !== null && (INLINE_HTML_TAGS.has(bare.name) || BLOCK_HTML_TAGS.has(bare.name));
}

export function htmlAsPlainText(raw: string): string | null {
  const tags = raw.match(ANY_TAG) ?? [];
  if (!tags.every(isAllowedTag)) return null;
  return raw.replace(ANY_TAG, (tag) => {
    if (COMMENT.test(tag)) return '';
    if (isBreakTag(tag)) return '\n';
    return parseBareTag(tag)?.name === 'summary' && tag.startsWith('</') ? '\n' : '';
  });
}
