import { LAW_ALIASES, datasetDate, foldLawText, lawUrl, parseArticleSpec, splitLawAndArticles } from '../twLaw/lawText';
import type { ArticleRow, LawIndex, LawRow } from '../twLaw/lawIndex';
import { fetchOfficial, keywords, officialPolicy, within, type LegalSource } from './officialSources';
import { historicalArticles } from './history';
import { onlineArticles } from './onlineArticles';

const policy = officialPolicy('TW', '')!;

function articleSource(index: LawIndex, law: LawRow, row: ArticleRow): LegalSource {
  return { title: `${law.name}第${row.no}條`, text: row.body.trim().slice(0, 4_000), kind: 'statute', jurisdiction: 'TW',
    url: lawUrl(law.pcode, row.no), dateBasis: 'snapshot', asOf: datasetDate(index.meta.updates[law.source] ?? '') || undefined };
}

export async function statutes(query: string, signal: AbortSignal, asOf?: string): Promise<LegalSource[]> {
  const spec = splitLawAndArticles(query);
  const name = LAW_ALIASES[spec.law] ?? spec.law;
  if (asOf && spec.articles && ['勞動基準法', '勞工退休金條例', '勞資爭議處理法'].includes(name)) {
    const { readLaborEdition } = await import('../twLaw/lawEditions');
    const edition = await readLaborEdition(name, asOf, spec.articles, async (url) => (await fetchOfficial(url, policy, signal)).text);
    return edition.articles.slice(0, 6).map((row) => ({ title: `${edition.law}${row.article}`, url: row.url, text: row.text,
      jurisdiction: 'TW', kind: 'statute', dateBasis: 'published', asOf: edition.published_on }));
  }
  const { lawStore } = await import('../twLaw/lawConnection');
  const index = await within(lawStore().ready(), signal).catch(() => undefined);
  signal.throwIfAborted();
  if (spec.articles) {
    const { items, unreadable } = parseArticleSpec(spec.articles);
    if (unreadable.length || !items.length) return [];
    if (!index) return onlineArticles(name, items, signal, asOf);
    const law = index.findLaws(name, 5).find((row) => !row.abolished && foldLawText(row.name) === foldLawText(name));
    if (law && asOf) {
      const history = await historicalArticles(law.name, law.pcode, items, asOf, signal);
      if (history.length) return history;
    }
    return law ? index.articles(law.id, items, 6).map((row) => articleSource(index, law, row)) : [];
  }
  const terms = keywords(query).slice(0, 5);
  if (!index || !terms.length) return [];
  return index.search({ terms, includeOrders: true, includeAbolished: false, limit: 3 }).flatMap((row) => {
    const law = index.law(row.law);
    return law ? [articleSource(index, law, row)] : [];
  });
}
