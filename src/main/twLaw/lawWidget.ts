import { NAMES_MAX, type LawArticle, type LawQuery, type LawWidget } from '../../shared/widgets/law';
import type { ArticleRow, LawIndex, LawRow } from './lawIndex';
import { datasetDate, LAW_ALIASES, parseArticleSpec } from './lawText';

export function lawWidget(index: LawIndex, law: LawRow, rows: readonly Pick<ArticleRow, 'no' | 'chapter' | 'body'>[], now = Date.now()): LawWidget | null {
  if (rows.length === 0) return null;
  const order = index.articleList(law.id).map(({ no }) => no);
  const others = index.namesEndingWith([law.name, ...Object.keys(LAW_ALIASES).filter((short) => LAW_ALIASES[short] === law.name)]).slice(0, NAMES_MAX);
  return {
    k: 'law', v: 1, r: now,
    l: [{ p: law.pcode, n: law.name, m: law.modified, u: datasetDate(index.meta.updates[law.source] ?? ''), ...(law.abolished ? { x: 1 as const } : {}), ...(others.length > 0 ? { o: others } : {}) }],
    a: rows.map((row): LawArticle => {
      const at = order.indexOf(row.no);
      return {
        l: 0, n: row.no, c: row.chapter, b: row.body.trim(),
        ...(at > 0 ? { f: order[at - 1] } : {}), ...(at >= 0 && at < order.length - 1 ? { g: order[at + 1] } : {}),
      };
    }),
  };
}

export function lawArticleFor(index: LawIndex, { p, m, n }: LawQuery): LawWidget | null {
  const law = index.lawByCode(p);
  if (!law || law.modified !== m) return null;
  return lawWidget(index, law, index.articles(law.id, parseArticleSpec(n).items, 1));
}
