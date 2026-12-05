import type { PageRead } from '../pageReader';
import { wordpressApiReader } from './wordpressApi';

export interface PageLinkedApiReader {
  address: (html: string, url: string) => string | null;
  read: (answer: unknown, html: string, url: string) => PageRead | null;
}

export const PAGE_LINKED_API_READERS: readonly PageLinkedApiReader[] = [wordpressApiReader];

interface LinkedApiDeps {
  fetchPage: (url: string, signal?: AbortSignal) => Promise<{ status: number; text: string }>;
  log: (line: string) => void;
}

function addressOf(html: string, url: string): { reader: PageLinkedApiReader; address: string } | null {
  for (const reader of PAGE_LINKED_API_READERS) {
    try {
      const address = reader.address(html, url);
      if (address) return { reader, address };
    } catch {
    }
  }
  return null;
}

export async function readThroughLinkedApi(html: string, url: string, deps: LinkedApiDeps, signal?: AbortSignal): Promise<PageRead | null> {
  const found = addressOf(html, url);
  if (!found) return null;
  try {
    const answer = await deps.fetchPage(found.address, signal);
    const page = answer.status < 400 ? found.reader.read(JSON.parse(answer.text), html, url) : null;
    if (!page) deps.log(`📄 [PageRead] ${new URL(url).hostname}'s API answered ${answer.status} with no post: reading the page`);
    return page;
  } catch (err) {
    if (signal?.aborted) throw err;
    deps.log(`📄 [PageRead] ${new URL(url).hostname}'s API failed, ${err instanceof Error ? err.message : String(err)}: reading the page`);
    return null;
  }
}
