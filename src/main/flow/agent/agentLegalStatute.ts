import type { LegalEvidence } from '../../legalResearch/legalEvidence';
import { readArticles, renderArticle, resolveLaw, searchArticles, type StatuteArticle } from '../../legalResearch/legalStatutes';
import { within } from '../../legalResearch/officialSources';
import { parseArticleSpec } from '../../twLaw/lawText';
import { FlowAbortError } from '../runtime';
import { deadline, failure, finish, SourceList, type LegalToolOutcome } from './agentLegalShared';

const INDEX_WAIT_MS = 300_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function articleBlock(list: SourceList, article: StatuteArticle): string {
  const status = article.abolished ? ' · ABOLISHED' : '';
  const mark = list.add(`${article.law}第${article.article}條`, article.url, article.body, 'statute', { law: article.law, article: article.article });
  const chapter = article.chapter ? ` · ${article.chapter.replace(/\s+/g, ' ').slice(0, 60)}` : '';
  return `${mark} ${article.law} 第${article.article}條 · data as of ${article.dataDate || 'unknown'}${status}${chapter}\n${renderArticle(article)}`;
}

async function historical(law: string, articles: string, asOf: string, list: SourceList, evidence: LegalEvidence | undefined, signal: AbortSignal): Promise<LegalToolOutcome> {
  const { statutes } = await import('../../legalResearch/taiwan');
  const rows = await statutes(`${law}第${articles.replace(/^第|條$/g, '')}條`, signal, asOf).catch(() => []);
  const dated = rows.filter((row) => row.dateBasis === 'published' || row.dateBasis === 'effective');
  if (!dated.length) {
    return failure(`no version of ${law} in force on ${asOf} could be read. Do not apply today's text to that date: say the historical wording was not checked.`);
  }
  const lines = dated.map((row) => {
    const mark = list.add(row.title, row.url, row.text, 'statute');
    return `${mark} ${row.title} · version ${row.dateBasis} ${row.asOf ?? ''} (asked for ${asOf})\n${row.text}`;
  });
  return finish(list, lines, evidence);
}

export async function runStatute(config: Record<string, string>, evidence: LegalEvidence | undefined, signal?: AbortSignal): Promise<LegalToolOutcome> {
  const lawName = (config.law ?? '').trim();
  const articles = (config.articles ?? '').trim();
  const query = (config.query ?? '').trim();
  const asOf = (config.as_of ?? '').trim();
  if (!articles && !query) return failure('give "law" with "articles" to read, or "query" (statute words) to find articles.');
  if (articles && !lawName) return failure('"articles" needs "law", the statute\'s name.');
  if (asOf && !DATE.test(asOf)) return failure('"as_of" must be YYYY-MM-DD.');
  if (query.length > 80 || /https?:|[\r\n<>@]/.test(query)) return failure('"query" must be a few statute words.');
  const wait = deadline(signal, INDEX_WAIT_MS);
  const list = new SourceList();
  const { lawStore } = await import('../../twLaw/lawConnection');
  const index = await within(lawStore().ready(), wait).catch(() => undefined);
  if (signal?.aborted) throw new FlowAbortError();
  if (!index && articles && asOf) return historical(lawName, articles, asOf, list, evidence, wait);
  if (!index) return failure('the Taiwan law database is not available right now (it is downloaded on first use). Say the statutes were not checked.');
  if (evidence) evidence.index = index;
  const found = lawName ? resolveLaw(index, lawName) : undefined;
  if (found && 'candidates' in found) {
    return failure(`no law is named exactly "${lawName}".${found.candidates.length ? ` Closest names: ${found.candidates.join('、')}. Use the exact name of the one you mean.` : ''}`);
  }
  const law = found?.law;
  const unchangedSince = Boolean(asOf && law?.modified && asOf.replaceAll('-', '') >= law.modified);
  if (articles && asOf && (!law || !unchangedSince)) return historical(law?.name ?? lawName, articles, asOf, list, evidence, wait);
  if (articles && law) {
    const { articles: rows, unreadable } = readArticles(index, law, articles);
    if (unreadable.length) return failure(`unreadable article number(s): ${unreadable.join(', ')}. Write them like 184, 184-1 or 1~5.`);
    if (!rows.length) {
      const wanted = parseArticleSpec(articles).items.length;
      return failure(`${law.name} has no article ${articles}${wanted ? '' : ' that could be read'}. Check the number; use "query" to find the right article.`);
    }
    const blocks = rows.map((row) => articleBlock(list, row));
    if (unchangedSince) {
      const amended = law.modified.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
      blocks.unshift(`${law.name} was last amended ${amended}, before ${asOf}: this current text is the version that applied on ${asOf} (check the effective date only if the amendment was close to it).`);
    }
    return finish(list, blocks, evidence);
  }
  const hits = searchArticles(index, query.split(/\s+/), law);
  if (!hits.length) {
    return failure(`no article${law ? ` of ${law.name}` : ''} contains all of: ${query}. Use fewer or other words, in the statute's own wording.`);
  }
  const lines = hits.map((row) => {
    const preview = row.body.replace(/\s+/g, ' ');
    return `- ${row.law} 第${row.article}條: ${preview.length > 140 ? `${preview.slice(0, 140)}…` : preview}`;
  });
  return { observation: [`Articles containing "${query}" (previews; read an article with "law" and "articles" before relying on it):`, ...lines].join('\n'), status: 'ok' };
}
