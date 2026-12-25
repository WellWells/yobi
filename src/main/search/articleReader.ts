import { parseHTML } from 'linkedom';
import { Readability, isProbablyReaderable } from '@mozilla/readability';
import { markBlocks, restoreLostBlocks } from './lostParagraphs';

const MAX_ELEMENTS = 20_000;
const MAX_DEPTH = 512;

export interface Article {
  title: string;
  content: string;
}

function elementCount(html: string): number {
  let count = 0;
  for (let at = html.indexOf('<'); at !== -1; at = html.indexOf('<', at + 1)) {
    if (/[a-z]/i.test(html.charAt(at + 1))) count += 1;
  }
  return count;
}

function isDeeperThan(root: Element, limit: number): boolean {
  let level: Element[] = [root];
  for (let depth = 1; level.length > 0; depth += 1) {
    if (depth > limit) return true;
    level = level.flatMap((element) => [...element.children]);
  }
  return false;
}

export function readArticle(html: string, options?: { skipArticleCheck?: boolean }): Article | null {
  const elements = elementCount(html);
  if (elements > MAX_ELEMENTS) throw new Error(`${elements} elements`);
  const { document } = parseHTML(/^\s*(?:<!doctype|<html)/i.test(html) ? html : `<html>${html}</html>`);
  const doc = document as unknown as Document;
  if (isDeeperThan(doc.documentElement, MAX_DEPTH)) throw new Error(`nested deeper than ${MAX_DEPTH} levels`);
  if (!options?.skipArticleCheck && !isProbablyReaderable(doc)) return null;
  const title = doc.title.trim();
  const blocks = markBlocks(doc);
  const article = new Readability(doc).parse();
  if (!article?.content) return null;
  const { document: copy } = parseHTML(`<html><body>${article.content}</body></html>`);
  const body = (copy as unknown as Document).body;
  return { title, content: restoreLostBlocks(body, blocks) ? body.innerHTML : article.content };
}
