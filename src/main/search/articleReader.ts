import { parseHTML } from 'linkedom';
import { Readability, isProbablyReaderable } from '@mozilla/readability';

const MAX_ELEMENTS = 20_000;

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

export function readArticle(html: string, options?: { skipArticleCheck?: boolean }): Article | null {
  const elements = elementCount(html);
  if (elements > MAX_ELEMENTS) throw new Error(`${elements} elements`);
  const { document } = parseHTML(/^\s*(?:<!doctype|<html)/i.test(html) ? html : `<html>${html}</html>`);
  const doc = document as unknown as Document;
  if (!options?.skipArticleCheck && !isProbablyReaderable(doc)) return null;
  const title = doc.title.trim();
  const article = new Readability(doc).parse();
  return article?.content ? { title, content: article.content } : null;
}
