import { fillTemplate } from '../fillTemplate';
import type { LawArticle, LawSource, LawWidget } from './law';

type Translate = (key: string) => string;

export interface LawLabels {
  title: string;
  article: string;
  abolished: string;
  amended: string;
  source: string;
  others: string;
  leftOut: string;
  more: string;
  and: string;
}

export function buildLawLabels(t: Translate): LawLabels {
  return {
    title: t('widget.law.title'), article: t('widget.law.article'), abolished: t('widget.law.abolished'),
    amended: t('widget.law.amended'), source: t('widget.law.source'), others: t('widget.law.others'),
    leftOut: t('widget.law.leftOut'), more: t('widget.law.more'), and: t('widget.law.and'),
  };
}

export const articleName = (n: string, labels: LawLabels): string => fillTemplate(labels.article, { number: n });

export const chapterText = ({ c }: LawArticle): string => c.replace(/第\s*([\d零〇一二三四五六七八九十百千]+)\s*([編章節款目])(之\s*[一二三四五六七八九十]+)?/gu, (_, number: string, kind: string, sub = '') => `第${number}${kind}${sub.replace(/\s/g, '')}`);

const slashed = (compact: string): string => `${compact.slice(0, 4)}/${compact.slice(4, 6)}/${compact.slice(6)}`;

export const abolishedText = (source: LawSource, labels: LawLabels): string => (source.x ? fillTemplate(labels.abolished, { law: source.n }) : '');

export function lawNotes(source: LawSource, widget: LawWidget, labels: LawLabels): string[] {
  return [
    fillTemplate(labels.amended, { law: source.n, date: slashed(source.m) }),
    ...(widget.o ? [fillTemplate(labels.leftOut, { count: widget.o })] : []),
    fillTemplate(labels.source, { date: source.u.replaceAll('-', '/') }),
  ];
}
