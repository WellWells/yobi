import { load } from 'cheerio';
import { articleKey, articleOrder, lawUrl, parseArticleRef, type ArticleSpecItem } from '../twLaw/lawText';
import { historicalArticles } from './history';
import { fetchOfficial, officialPolicy, type LegalSource } from './officialSources';
import { publicLegalTerms } from './publicTerms';

const policy = officialPolicy('TW', '')!;

export async function onlineArticles(name: string, items: ArticleSpecItem[], signal: AbortSignal, asOf?: string): Promise<LegalSource[]> {
  if (!items.length || publicLegalTerms(name, 'TW') !== name) return [];
  const suggestion = await fetchOfficial('https://law.moj.gov.tw/controls/GetTermList.ashx', policy, signal, {
    method: 'POST', body: new URLSearchParams({ term: name, type: 'ONEBAR' }),
  });
  const data: unknown = JSON.parse(suggestion.text);
  const pcode = Array.isArray(data) && data.find((item) => item?.TERM === name && /^[A-Z]\d{7}$/.test(item?.PCODE))?.PCODE;
  if (typeof pcode !== 'string') return [];
  if (asOf) {
    const history = await historicalArticles(name, pcode, items, asOf, signal);
    if (history.length) return history;
  }
  const reads = await Promise.allSettled(items.filter((item) => articleOrder(item.from) === articleOrder(item.to)).slice(0, 4).map(async (item): Promise<LegalSource[]> => {
    const no = articleKey(item.from);
    const page = await fetchOfficial(lawUrl(pcode, no), policy, signal);
    const $ = load(page.text);
    if ($('#hlLawName').text().trim() !== name) return [];
    const row = $('.law-content .row').first();
    const article = parseArticleRef(row.find('.col-no').text());
    const text = row.find('.law-article > div').map((_, node) => $(node).text().trim()).get().join('\n');
    if (!article || articleKey(article) !== no || !text) return [];
    return [{ title: `${name}第${no}條`, url: page.url, text: text.slice(0, 4_000),
      jurisdiction: 'TW', kind: 'statute', dateBasis: 'snapshot', asOf: new Date().toISOString().slice(0, 10) }];
  }));
  return reads.flatMap((read) => read.status === 'fulfilled' ? read.value : []);
}
