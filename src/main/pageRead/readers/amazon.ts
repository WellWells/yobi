import { load, type CheerioAPI } from 'cheerio';
import { textOf } from '../pageExtract';
import type { PageRead } from '../pageReader';
import type { PageSiteReader } from './index';
import { readerPage } from './readerPage';

const STORE_HOST = /(?:^|\.)amazon\.(?:com|co\.jp|co\.uk|de|fr|it|es|ca|in|nl|se|pl|sg|ae|sa|eg|com\.au|com\.mx|com\.br|com\.tr|com\.be)$/;
const PRODUCT_PATH = /\/(?:dp|gp\/product|gp\/aw\/d)\/[A-Z0-9]{10}(?:[/?]|$)/;
const PRICE_BLOCKS = ['#corePrice_feature_div', '#corePriceDisplay_desktop_feature_div', '#corePrice_desktop', '#apex_desktop'];

function textIn($: CheerioAPI, selector: string): string {
  const element = $(selector).first().get(0);
  return element ? textOf($, element).trim() : '';
}

function priceOf($: CheerioAPI): string {
  for (const block of PRICE_BLOCKS) {
    const price = $(`${block} .a-price .a-offscreen`).first().text().trim();
    if (price) return price;
  }
  return '';
}

function ratingOf($: CheerioAPI): string {
  const stars = /\d+(?:[.,]\d+)?/.exec($('#acrPopover span[aria-hidden="true"]').first().text())?.[0] ?? '';
  const count = /\d[\d,.]*/.exec($('#acrCustomerReviewText').first().text())?.[0] ?? '';
  if (!stars) return '';
  return count ? `★ ${stars} (${count})` : `★ ${stars}`;
}

function bulletsOf($: CheerioAPI): string {
  return $('#feature-bullets li .a-list-item').toArray()
    .map((item) => textOf($, item).trim())
    .filter(Boolean)
    .map((line) => `- ${line}`)
    .join('\n');
}

export function readAmazonProduct(html: string, url: string): PageRead | null {
  const $ = load(html);
  const name = textIn($, '#productTitle');
  const about = [bulletsOf($), textIn($, '#productDescription')].filter(Boolean).join('\n\n');
  if (!name || !about) return null;
  const text = [name, priceOf($), ratingOf($), about].filter(Boolean).join('\n\n');
  return readerPage({ title: name, author: '', publishedAt: '', siteName: 'Amazon', url, text });
}

export const amazonReader: PageSiteReader = {
  matches: (url) => STORE_HOST.test(url.hostname) && PRODUCT_PATH.test(url.pathname),
  read: readAmazonProduct,
};
