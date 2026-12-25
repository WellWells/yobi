import React, { useEffect, useRef, useState } from 'react';
import { Anchor, Box, Text, VisuallyHidden } from '@mantine/core';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { articleLinks, isDrawn } from '../../../../shared/lawArticle';
import { articleText, inBlocks, type LawArticle, type LawSource } from '../../../../shared/widgets/law';
import { AppButton } from '../AppButton';
import styles from './law.module.css';

function Line({ text, law, own, onOpen }: { text: string; law: LawSource; own: string; onOpen: (n: string) => void }): React.ReactElement {
  const links = articleLinks(text, law.n, law.o).filter(({ article }) => article !== own);
  return (
    <>
      {links.map(({ start, end, article }, i) => (
        <React.Fragment key={start}>
          {text.slice(links[i - 1]?.end ?? 0, start)}
          <Anchor component="button" type="button" data-inline className={styles.link} onClick={() => onOpen(article)}>{text.slice(start, end)}</Anchor>
        </React.Fragment>
      ))}
      {text.slice(links.at(-1)?.end ?? 0)}
    </>
  );
}

interface LawTextProps {
  article: LawArticle;
  law: LawSource;
  onOpen: (n: string) => void;
  t: (key: string) => string;
}

export function LawText({ article, law, onOpen, t }: LawTextProps): React.ReactElement {
  const [whole, setWhole] = useState(false);
  const unfolded = useRef<HTMLDivElement>(null);
  useEffect(() => { if (whole) unfolded.current?.focus(); }, [whole]);
  const { lines, numbered, opens } = articleText(article);
  const marked = numbered ? article.j ?? [] : [];
  const left = lines.length - opens;
  return (
    <>
      <Box className={styles.text} data-numbered={numbered || undefined}>
        {inBlocks(whole ? lines : lines.slice(0, opens)).map((block) => {
          const [{ paragraph, item, sub, text }] = block;
          const i = lines.indexOf(block[0]);
          if (isDrawn(text)) return <Box key={i} component="pre" tabIndex={0} role="group" aria-label={t('widget.law.table')} className={styles.drawn}>{block.map((line) => line.text).join('\n')}</Box>;
          const first = !item && !sub;
          const named = marked.includes(paragraph);
          return (
            <Box key={i} {...(i === opens ? { ref: unfolded, tabIndex: -1 } : {})} className={styles.line} data-named={named || undefined} data-depth={sub ? (item ? 1 : 0) + sub : item ? 1 : 0}>
              {numbered && <Box component="span" className={styles.number}>{first && paragraph}</Box>}
              <Text component="span" fz="inherit" c="var(--text-primary)" lh="inherit">
                {named && first && <VisuallyHidden>{t('widget.law.named')}</VisuallyHidden>}
                <Line text={text} law={law} own={article.n} onOpen={onOpen} />
              </Text>
            </Box>
          );
        })}
      </Box>
      {marked.length > 0 && <Text fz="inherit" c="var(--text-muted)" mt={6}>{t('widget.law.marked')}</Text>}
      {!whole && left > 0 && (
        <AppButton variant="light" size="compact-sm" mt={8} className={styles.small} onClick={() => setWhole(true)}>
          {fillTemplate(t('widget.law.whole'), { count: left })}
        </AppButton>
      )}
    </>
  );
}
