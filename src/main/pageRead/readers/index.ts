import type { PageRead } from '../pageReader';
import { amazonReader } from './amazon';
import { bahamutReader } from './bahamut';
import { bloggerReader } from './blogger';
import { discourseReader } from './discourse';
import { githubReader } from './github';
import { linkedinReader } from './linkedin';
import { mediawikiReader } from './mediawiki';
import { mobile01Reader } from './mobile01';
import { pinterestReader } from './pinterest';
import { productReader } from './product';
import { wordpressReader } from './wordpress';
import { xenforoReader } from './xenforo';

export interface PageSiteReader {
  matches: (url: URL, html: string) => boolean;
  read: (html: string, url: string) => PageRead | null;
}

export const PAGE_READERS: readonly PageSiteReader[] = [
  linkedinReader, pinterestReader, discourseReader, xenforoReader, bahamutReader, mobile01Reader, mediawikiReader, githubReader,
  amazonReader, wordpressReader, bloggerReader,
  productReader,
];

export function readBySite(html: string, url: string): PageRead | null {
  try {
    const address = new URL(url);
    for (const reader of PAGE_READERS) {
      const page = reader.matches(address, html) ? reader.read(html, url) : null;
      if (page) return page;
    }
  } catch {
    return null;
  }
  return null;
}
