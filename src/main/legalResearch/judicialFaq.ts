import { load } from 'cheerio';
import { fetchOfficial, keywords, officialPolicy, pageExcerpt, type LegalSource } from './officialSources';

const FORM = 'https://www.judicial.gov.tw/tw/lp-1303-1.html';
const policy = officialPolicy('TW', '')!;

export async function judicialFaq(query: string, signal: AbortSignal): Promise<LegalSource[]> {
  const terms = keywords(query);
  if (!terms.length) return [];
  const body = new URLSearchParams({ Action: 'Qeury', Q_DMBody: terms[0] });
  const results = load((await fetchOfficial(FORM, policy, signal, { method: 'POST', body })).text);
  const links = results('a[href*="/cp-1303-"]').toArray().map((node) => ({
    url: new URL(results(node).attr('href')!, FORM).href,
    title: results(node).attr('title') ?? '',
  })).filter((link) => link.title && link.url.startsWith('https://www.judicial.gov.tw/tw/cp-1303-'));
  const ranked = links.sort((a, b) => terms.filter((term) => b.title.includes(term)).length -
    terms.filter((term) => a.title.includes(term)).length).slice(0, 4);
  const pages = await Promise.allSettled(ranked.map(async (link): Promise<LegalSource | undefined> => {
    const page = await fetchOfficial(link.url, policy, signal);
    const excerpt = pageExcerpt(page.text, query, 'agency');
    if (excerpt) return { ...excerpt, title: link.title, url: page.url, kind: 'agency', jurisdiction: 'TW' };
  }));
  return pages.flatMap((page) => page.status === 'fulfilled' && page.value ? [page.value] : []).slice(0, 2);
}
