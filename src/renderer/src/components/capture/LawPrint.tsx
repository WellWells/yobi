import React from 'react';
import { isDrawn } from '../../../../shared/lawArticle';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { articleText, inBlocks, type LawView, type LawWidget } from '../../../../shared/widgets/law';
import { abolishedText, articleName, chapterText, lawNotes, type LawLabels } from '../../../../shared/widgets/lawLabels';
import './stockPrint.css';
import './lawPrint.css';

const PRINTS_WHOLE = 6_000;

export function LawPrint({ item: { widget, view }, labels }: { item: { widget: LawWidget; view: LawView }; labels: LawLabels }): React.ReactElement {
  const article = widget.a[view.i];
  const source = widget.l[article.l];
  const { lines, numbered, opens } = articleText(article);
  const printed = article.b.length > PRINTS_WHOLE ? lines.slice(0, opens) : lines;
  const others = widget.a.filter((one) => one !== article && !one.v).map((one) => `${widget.l[one.l].n} ${articleName(one.n, labels)}`);
  const notes = [
    ...(printed.length < lines.length ? [fillTemplate(labels.more, { count: lines.length - printed.length })] : []),
    ...(others.length > 0 ? [fillTemplate(labels.others, { articles: others.join(labels.and) })] : []),
    ...lawNotes(source, widget, labels),
  ];
  return (
    <div className="stock-card law-print">
      <div className="stock-card-head">
        <span className="stock-card-name">{`${source.n} ${articleName(article.n, labels)}`}</span>
        {article.c && <span>{chapterText(article)}</span>}
      </div>
      {source.x && <div className="stock-card-row"><b>{abolishedText(source, labels)}</b></div>}
      <div className="law-print-text">
        {inBlocks(printed).map(([{ paragraph, item, sub, text }, ...rest], i) => (isDrawn(text) ? (
          <pre key={i} className="law-print-drawn">{[text, ...rest.map((line) => line.text)].join('\n')}</pre>
        ) : (
          <div key={i} className="law-print-line" data-depth={sub ? (item ? 1 : 0) + sub : item ? 1 : 0}>
            {numbered && <span className="law-print-number">{!item && !sub && paragraph}</span>}
            <span>{text}</span>
          </div>
        )))}
      </div>
      {notes.map((note) => <div key={note} className="stock-card-row stock-card-muted">{note}</div>)}
    </div>
  );
}
