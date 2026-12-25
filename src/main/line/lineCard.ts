import { goField, goTrimSpace, isObject, metaString, parseJson, parseMeta, type LinkPreview } from './lineMessageParts';

export interface Card {
  text?: string;
  links?: LinkPreview[];
}

type JsonObject = Record<string, unknown>;

const str = (node: JsonObject, name: string): string => {
  const value = goField(node, name);
  return typeof value === 'string' ? value : '';
};

const child = (node: JsonObject, name: string): JsonObject | null => {
  const value = goField(node, name);
  return isObject(value) ? value : null;
};

function addLink(links: LinkPreview[], url: string, title: string): void {
  if (!url) return;
  const shown = goTrimSpace(title);
  const same = links.find((link) => link.url === url);
  if (same) {
    if (!same.title && shown) same.title = shown;
    return;
  }
  links.push({ url, ...(shown ? { title: shown } : {}) });
}

function read(node: JsonObject | null, links: LinkPreview[]): string {
  if (!node) return '';
  const parts: string[] = [];
  const contents = goField(node, 'contents');
  const inside = Array.isArray(contents) ? contents.filter(isObject) : [];
  let text = str(node, 'text');
  const type = str(node, 'type');
  if (type === 'text') {
    for (const span of inside) text += str(span, 'text');
    parts.push(goTrimSpace(text));
  } else {
    for (const name of ['header', 'hero', 'body', 'footer']) parts.push(read(child(node, name), links));
    for (const part of inside) parts.push(read(part, links));
  }
  const action = child(node, 'action') ?? {};
  const label = str(action, 'label');
  const uri = str(action, 'uri');
  if (uri) addLink(links, uri, label || text);
  else if (type === 'button') parts.push(label);
  const shown = parts.filter((part) => part !== '');
  const layout = str(node, 'layout');
  const row = (layout === 'horizontal' || layout === 'baseline') && !shown.some((part) => part.includes('\n'));
  return shown.join(row ? ' ' : '\n');
}

export function parseCard(meta: JsonObject, alt: string): Card | undefined {
  const links: LinkPreview[] = [];
  const flex = parseJson(metaString(meta, 'FLEX_JSON'));
  let text = isObject(flex) ? read(flex, links) : '';
  const markup = parseJson(metaString(meta, 'MARKUP_JSON'));
  const actions = isObject(markup) ? child(markup, 'actions') : null;
  for (const key of Object.keys(actions ?? {}).sort()) {
    const action = actions?.[key];
    if (isObject(action)) addLink(links, str(child(action, 'params') ?? {}, 'linkUri'), str(action, 'text'));
  }
  if (text === goTrimSpace(alt)) text = '';
  if (!text && links.length === 0) return undefined;
  return { ...(text ? { text } : {}), ...(links.length > 0 ? { links } : {}) };
}

export function cardWords(metadata: string): string {
  const meta = parseMeta(metadata);
  const card = parseCard(meta, '');
  return [metaString(meta, 'ALT_TEXT'), card?.text ?? '', ...(card?.links ?? []).map((link) => link.title ?? '')].join('\n');
}
