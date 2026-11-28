import React, { useEffect, useState } from 'react';
import { Box, Group, Stack, Text } from '@mantine/core';
import { ipcEvents, rssApi } from '../../../api/electronApi';
import { AppButton } from '../../../components/AppButton';
import { GroupHeader } from '../../../components/GroupHeader';
import { useI18nStore } from '../../../store/i18nStore';
import { FeedItemRow } from '../FeedPreview';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import { SKIPPED_LOG_DAYS, SKIPPED_LOG_MAX, type SkippedArticle } from '../../../../../shared/feedSkip';

/** Rows shown before "show all". */
const FIRST_ROWS = 5;

const REASON_STYLE = { overflowWrap: 'anywhere' } as const;

/** The articles a run's skip rules held back, read again after every run (`rss_skipped-<stepId>`). */
function useSkippedArticles(stepId: string, active: boolean): SkippedArticle[] {
  const [items, setItems] = useState<SkippedArticle[]>([]);
  useEffect(() => {
    if (!active) return undefined;
    let alive = true;
    const read = (): void => {
      void rssApi.skippedList(stepId).then((list) => {
        if (alive) setItems(list);
      }, () => {});
    };
    read();
    const unsubscribe = ipcEvents.onFlowExecutionEnded(read);
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [stepId, active]);
  return items;
}

/** One skipped article: its title linked, the rule, when, and the model's reason — to check the call. */
export const SkippedArticleRow: React.FC<{
  item: { title: string; link: string; rule?: number; reason?: string; ruleText?: string; at?: string };
  locale: string;
  t: (key: string) => string;
}> = ({ item, locale, t }) => {
  const why = item.reason ?? item.ruleText;
  return (
    <Stack gap={0}>
      <FeedItemRow
        item={{ title: item.title, link: item.link, ...(item.at ? { date: item.at } : {}) }}
        locale={locale}
        t={t}
        lead={fillTemplate(t('flow.skill.rss.skip.ruleNumber'), { n: String(item.rule ?? '') })}
      />
      {why && <Text fz="xs" c="var(--text-muted)" style={REASON_STYLE} data-skip-reason="">{why}</Text>}
    </Stack>
  );
};

/**
 * "Recently skipped": what the step's rules held back on real runs, newest first, with the rule and
 * the model's reason, so a wrong call can be found and the rules changed. Nothing is drawn until a
 * run has skipped something.
 */
export const SkippedArticles: React.FC<{ stepId: string; active: boolean; t: (key: string) => string }> = ({ stepId, active, t }) => {
  const locale = useI18nStore((s) => s.locale);
  const items = useSkippedArticles(stepId, active);
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  if (items.length === 0) return null;
  const shown = all ? items : items.slice(0, FIRST_ROWS);
  return (
    <Stack gap={4} data-skipped-articles="">
      <Group gap="xs" justify="space-between" wrap="nowrap">
        <GroupHeader
          label={fillTemplate(t('flow.skill.rss.skip.logTitle'), { count: items.length.toLocaleString(locale) })}
          variant="plain"
        />
        <AppButton variant="subtle" size="compact-xs" onClick={() => setOpen((v) => !v)} style={{ flexShrink: 0 }}>
          {t(open ? 'flow.skill.rss.skip.logHide' : 'flow.skill.rss.skip.logShow')}
        </AppButton>
      </Group>
      {open && (
        <>
          {shown.map((item) => <SkippedArticleRow key={item.link} item={item} locale={locale} t={t} />)}
          {!all && items.length > FIRST_ROWS && (
            <Box>
              <AppButton variant="subtle" size="compact-xs" onClick={() => setAll(true)}>
                {fillTemplate(t('flow.skill.rss.skip.logMore'), { count: items.length.toLocaleString(locale) })}
              </AppButton>
            </Box>
          )}
          <Text fz="xs" c="var(--text-muted)">
            {fillTemplate(t('flow.skill.rss.skip.logNote'), { days: String(SKIPPED_LOG_DAYS), max: String(SKIPPED_LOG_MAX) })}
          </Text>
        </>
      )}
    </Stack>
  );
};
