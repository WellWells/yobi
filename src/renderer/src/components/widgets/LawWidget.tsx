import React, { useContext, useRef } from 'react';
import { Anchor, Box, Text } from '@mantine/core';
import { CornerUpLeft } from 'lucide-react';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { lawUrl } from '../../../../shared/lawArticle';
import {
  heldArticle, lawGoBack, lawGoTo, lawQueryOf, lawWithRead, type LawView, type LawWidget as Law,
} from '../../../../shared/widgets/law';
import { abolishedText, articleName, chapterText, lawNotes } from '../../../../shared/widgets/lawLabels';
import { clipboardApi } from '../../api/electronApi';
import { useTurnWidget, type WidgetProps } from '../../hooks/useTurnWidget';
import { announce } from '../../store/announcerStore';
import { useWidgetStore } from '../../store/widgetStore';
import { MarkdownLabelsContext } from '../../utils/markdownConfig';
import { AppButton } from '../AppButton';
import { StatusLine } from '../StatusLine';
import { LawText } from './LawText';
import { Pager } from './Pager';
import { WidgetCard } from './WidgetCard';
import { WidgetRead } from './WidgetRead';
import styles from './law.module.css';

export const LawWidget = React.memo<WidgetProps<Law>>(({ opened, slot, t }) => {
  const labels = useContext(MarkdownLabelsContext)?.law;
  const { shown: { widget, view }, look, add, asked } = useTurnWidget(slot, opened);
  const heading = useRef<HTMLDivElement>(null);
  if (!labels) return null;

  const article = widget.a[view.i];
  const source = widget.l[article.l];
  const reading = asked?.state === 'reading';
  const url = lawUrl(source.p, article.n);
  const cited = widget.l.map((law, l) => ({ law, articles: widget.a.flatMap((one, i) => (one.l === l && !one.v ? [{ ...one, i }] : [])) })).filter(({ articles }) => articles.length > 0);
  const several = cited.reduce((sum, { articles }) => sum + articles.length, 0) > 1;

  const go = (next: LawView): void => {
    useWidgetStore.getState().leave(slot);
    look(next);
  };
  const land = (n: string): void => {
    heading.current?.focus();
    announce(articleName(n, labels));
  };
  const open = async (n: string, moves: boolean): Promise<void> => {
    const held = heldArticle(widget, article, n);
    if (held >= 0) go(lawGoTo(view, held));
    else if (!await add(lawQueryOf(widget, article, n), (read, now) => lawWithRead(now.widget, now.view, read))) return;
    if (moves) land(n);
  };
  const back = view.h?.at(-1);

  return (
    <WidgetCard
      kind="law"
      title={labels.title}
      foot={(
        <>
          {lawNotes(source, widget, labels).map((note) => <Text key={note} fz="inherit" c="inherit">{note}</Text>)}
          <Anchor href={url} fz="inherit" c="var(--accent-text)" onClick={(event) => { event.preventDefault(); void clipboardApi.openExternalUrl(url); }}>{t('widget.law.site')}</Anchor>
        </>
      )}
    >
      {several && (
        <Box className={styles.cited} role="group" aria-label={t('widget.law.cited')}>
          {cited.map(({ law, articles }) => (
            <Box key={`${law.p}${law.m}`} className={styles.citedLaw}>
              <Text component="span" fz="inherit">{law.n}</Text>
              {articles.map(({ i, n }) => (
                <AppButton
                  key={n}
                  variant={i === view.i ? 'filled' : 'default'}
                  size="compact-sm"
                  className={styles.small}
                  aria-pressed={i === view.i}
                  aria-label={`${law.n} ${articleName(n, labels)}`}
                  onClick={() => go({ i })}
                >
                  {articleName(n, labels)}
                </AppButton>
              ))}
            </Box>
          ))}
        </Box>
      )}
      {back !== undefined && (
        <AppButton
          variant="subtle"
          size="compact-sm"
          className={styles.back}
          leftSection={<CornerUpLeft size={14} aria-hidden />}
          onClick={() => { go(lawGoBack(view)); land(widget.a[back].n); }}
        >
          {fillTemplate(t('widget.law.back'), { article: articleName(widget.a[back].n, labels) })}
        </AppButton>
      )}
      <Box ref={heading} tabIndex={-1} className={styles.heading}>
        <Text component="span" fz="var(--font-size-md)" fw={700} c="var(--text-primary)">{`${source.n} ${articleName(article.n, labels)}`}</Text>
        {article.c && <Text component="span" fz="inherit" c="var(--text-muted)">{chapterText(article)}</Text>}
      </Box>
      {source.x && <StatusLine tone="warning">{abolishedText(source, labels)}</StatusLine>}
      <LawText key={`${source.p}/${article.n}`} article={article} law={source} onOpen={(n) => { void open(n, true); }} t={t} />
      <WidgetRead asked={asked} none={t('widget.law.none')} onAgain={() => { if (asked?.query.k === 'law') void open(asked.query.n, true); }} t={t} />
      <Box mt={10}>
        <Pager
          worded
          range={articleName(article.n, labels)}
          before={{ label: article.f ? articleName(article.f, labels) : t('widget.law.before'), ...(article.f && !reading ? { go: () => { void open(article.f!, false); } } : {}) }}
          after={{ label: article.g ? articleName(article.g, labels) : t('widget.law.after'), ...(article.g && !reading ? { go: () => { void open(article.g!, false); } } : {}) }}
        />
      </Box>
    </WidgetCard>
  );
});
LawWidget.displayName = 'LawWidget';
