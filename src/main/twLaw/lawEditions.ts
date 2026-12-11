import { load } from 'cheerio';
import { readMinistryPage, requireEventDate } from './lawRemote';
import { LAW_ALIASES, articleKey, articleOrder, parseArticleRef, parseArticleSpec, ymd } from './lawText';

const BASE = 'https://laws.mol.gov.tw/FLAW/';
const EDITION_IDS = new Map([
  ['勞動基準法', 'FL014930'], ['勞工退休金條例', 'FL030634'], ['勞資爭議處理法', 'FL014924'],
]);

export async function readLaborEdition(
  law: string, asOf: string, spec: string, fetchHtml: (url: string) => Promise<string> = readMinistryPage,
) {
  const name = LAW_ALIASES[law] ?? law;
  const lawId = EDITION_IDS.get(name);
  if (!lawId) throw new Error('Dated editions are available for 勞動基準法, 勞工退休金條例 and 勞資爭議處理法.');
  requireEventDate(asOf);
  const { items, unreadable } = parseArticleSpec(spec);
  if (!items.length || unreadable.length) throw new Error('Specify the article numbers to read from the dated edition.');
  const history = load(await fetchHtml(`${BASE}FLAWDAT07.aspx?id=${lawId}`));
  const editions = new Map<string, string>();
  for (const link of history('a[href]').toArray()) {
    const href = history(link).attr('href') ?? '';
    const match = /^(?:FLAWDAT08|FLAWDAT0201)\.aspx\?id=(FL\d+)&ldate=(\d{8})$/i.exec(href);
    if (match && match[1] === lawId && ymd(match[2]) <= asOf) editions.set(match[2], `${BASE}${href}`);
  }
  const latest = [...editions.keys()].sort().at(-1);
  if (!latest) throw new Error('No published edition found on or before the event date.');
  const url = editions.get(latest)!;
  const page = load(await fetchHtml(url));
  const action = page('form#form1').attr('action');
  if (!action || new URL(action, url).href !== url) throw new Error('The returned edition could not be confirmed.');
  const articles = [];
  for (const row of page('.law-content .row').toArray()) {
    const ref = parseArticleRef(page(row).children('.col-no').text());
    if (!ref || !items.some(({ from, to }) => articleOrder(from) <= articleOrder(ref) && articleOrder(ref) <= articleOrder(to))) continue;
    const text = page(row).find('.col-data pre').text().replace(/\r\n?/g, '\n').trim();
    if (text) articles.push({ article: `第 ${articleKey(ref)} 條`, text, url });
  }
  if (!articles.length) throw new Error('No requested article could be read in this published edition.');
  if (JSON.stringify(articles).length > 11_000) throw new Error('Request fewer articles from this edition.');
  return {
    law: name, status: 'published edition', published_on: ymd(latest), as_of: asOf, url, articles,
    source: `勞動部勞動法令查詢系統, edition ${ymd(latest)}`,
    note: 'Edition selected by publication date only. Verify effective dates and transitional provisions before applying it. Only articles found are included.',
  };
}
