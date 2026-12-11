import { bestPassage, fetchOfficial, officialPolicy, pageExcerpt, permitsUrl, within, type LegalJurisdiction, type LegalSource } from './officialSources';
import { judicialFaq } from './judicialFaq';
import { constitutionalDecision, ministryDocument } from './officialDocuments';

const DOCUMENT = /釋字|憲判|函釋|字第\s*\d+\s*號|(?:立法|修正)理由/;

function isCourtPage({ hostname, pathname, searchParams }: URL): boolean {
  const page = pathname.toLowerCase();
  return (hostname === 'judgment.judicial.gov.tw' && page === '/fjud/data.aspx' && searchParams.get('ty') === 'JD') ||
    (hostname === 'cons.judicial.gov.tw' && page === '/docdata.aspx') ||
    (hostname === 'caselaw.nationalarchives.gov.uk' && /^\/(?:uksc|ewca|ewhc|ukpc|ukut)\//.test(page));
}

export async function webSources(query: string, jurisdiction: LegalJurisdiction, signal: AbortSignal): Promise<LegalSource[]> {
  const policy = officialPolicy(jurisdiction, query);
  if (!policy) return [];
  if (jurisdiction === 'TW') {
    if (DOCUMENT.test(query)) {
      const decision = await constitutionalDecision(query, signal).catch(() => undefined);
      if (decision) return [decision];
    } else {
      const answers = await judicialFaq(query, signal).catch(() => []);
      if (answers.length) return answers;
    }
    signal.throwIfAborted();
  }
  const candidates: string[] = [];
  if (jurisdiction === 'UK') {
    try {
      const params = new URLSearchParams({ q: query, count: '5', fields: 'link,title' });
      const page = await fetchOfficial(`https://www.gov.uk/api/search.json?${params}`, policy, signal);
      const result = JSON.parse(page.text) as { results?: { link?: string }[] };
      for (const row of result.results ?? []) if (row.link) candidates.push(new URL(row.link, 'https://www.gov.uk').href);
    } catch { signal.throwIfAborted(); }
  }
  if (!candidates.length) {
    const { searchWeb } = await import('../search/serp');
    const filter = policy.domains.map((domain) => `site:${domain}`).join(' OR ');
    const search = policy.domains.length > 1 ? `(${filter}) ${query}` : `${filter} ${query}`;
    const hits = await within(searchWeb(search, 'none', policy.locale), signal);
    for (const hit of hits) candidates.push(hit.url);
  }
  const urls = [...new Set(candidates)].filter((url) => {
    if (!permitsUrl(url, policy)) return false;
    return !/\/(?:search|search-results|results)(?:[./?]|$)/i.test(url);
  }).slice(0, 5);
  const reads = await Promise.allSettled(urls.map(async (url): Promise<LegalSource | undefined> => {
    const page = await fetchOfficial(url, policy, signal, {}, true);
    const kind = isCourtPage(new URL(page.url)) ? 'court' : 'agency';
    if (page.pdf) {
      const pages = [...page.text.matchAll(/^--- page (\d+) ---\n([\s\S]*?)(?=^--- |$(?![\s\S]))/gm)];
      const excerpts = pages.map((match) => ({ page: match[1], raw: match[2] }));
      const text = bestPassage(excerpts.map((entry) => entry.raw), query);
      const found = text && excerpts.find((entry) => entry.raw.replace(/\s+/g, ' ').includes(text));
      if (!found) return;
      return { title: found.raw.trim().split('\n')[0].slice(0, 160), url: `${page.url.split('#')[0]}#page=${found.page}`, kind, jurisdiction, text };
    }
    const excerpt = ministryDocument(page.text, page.url, query) ?? pageExcerpt(page.text, query, kind);
    if (excerpt) return { ...excerpt, url: page.url, kind, jurisdiction };
  }));
  return reads.flatMap((read) => read.status === 'fulfilled' && read.value ? [read.value] : []).slice(0, 3);
}
