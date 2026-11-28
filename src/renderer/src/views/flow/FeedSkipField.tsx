import React, { useEffect, useId, useRef, useState } from 'react';
import { Box, Checkbox, Group, Loader, Stack, Text } from '@mantine/core';
import { FlaskConical, ListChecks } from 'lucide-react';
import { rssApi } from '../../api/electronApi';
import { AppButton } from '../../components/AppButton';
import { AppTextarea } from '../../components/AppTextarea';
import { GroupHeader } from '../../components/GroupHeader';
import { SelectDropdown } from '../../components/SelectDropdown';
import { StatusLine } from '../../components/StatusLine';
import { useI18nStore } from '../../store/i18nStore';
import { SkippedArticleRow } from './skills/SkippedArticles';
import { useStepProviderOptions } from './skills/useStepProviderOptions';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { isPreviewableFeedUrl } from '../../../../shared/feedPreview';
import { withPickedKinds, type FeedKindChoice, type FeedSkipTryItem } from '../../../../shared/feedSkip';

type Work =
  | { kind: 'idle' }
  | { kind: 'busy'; what: 'analyze' | 'try' }
  | { kind: 'error'; message: string }
  | { kind: 'empty' }
  | { kind: 'kinds'; total: number; kinds: FeedKindChoice[]; picked: string[] }
  | { kind: 'tried'; items: FeedSkipTryItem[] };

const KIND_EXAMPLE_STYLE = { overflowWrap: 'anywhere' } as const;

export interface FeedSkipFieldProps {
  rules: string;
  onRulesChange: (value: string) => void;
  /** The address the rss step reads, as it will be read; not a literal http(s) one = no analysis. */
  feedUrl: string;
  /** The model that judges; "" = the current model. Given `onProviderChange`, the field picks it. */
  provider: string;
  onProviderChange?: (value: string) => void;
  label: string;
  t: (key: string) => string;
}

/**
 * "Skip these kinds of articles": the rules, one per line in the user's words, and two helpers
 * that read the feed's latest articles — the kinds they fall into for the user to tick, and what
 * the rules would skip among them, judged exactly as a run judges.
 */
export const FeedSkipField: React.FC<FeedSkipFieldProps> = ({
  rules, onRulesChange, feedUrl, provider, onProviderChange, label, t,
}) => {
  const slot = useId();
  const locale = useI18nStore((s) => s.locale);
  const [work, setWork] = useState<Work>({ kind: 'idle' });
  // The request in flight, if any: an answer is shown only while it is still the latest one asked.
  const pending = useRef<{ id: number; what: 'analyze' | 'try' } | null>(null);
  const nextId = useRef(0);
  const address = feedUrl.trim();
  const readable = isPreviewableFeedUrl(address);
  const ruleLines = rules.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const hasRules = ruleLines.length > 0;

  const drop = (): void => {
    if (pending.current) void rssApi.cancelSkipSetup(slot);
    pending.current = null;
  };

  // Other rules make a try about something else; the kinds do not depend on the rules.
  useEffect(() => {
    if (pending.current?.what === 'try') drop();
    setWork((current) => (current.kind === 'kinds' || (current.kind === 'busy' && current.what === 'analyze') ? current : { kind: 'idle' }));
    // `drop` only reads refs and the stable slot.
  }, [rules]);
  // Another address or model makes every answer about something else.
  useEffect(() => {
    drop();
    setWork({ kind: 'idle' });
  }, [address, provider]);
  useEffect(() => drop, []);

  const ask = async <R extends { status: string }>(
    what: 'analyze' | 'try',
    request: () => Promise<R>,
    shown: (result: R) => Work,
  ): Promise<void> => {
    drop();
    const id = ++nextId.current;
    pending.current = { id, what };
    setWork({ kind: 'busy', what });
    let next: Work;
    try {
      const result = await request();
      next = result.status === 'cancelled' ? { kind: 'idle' } : shown(result);
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      next = { kind: 'error', message: fillTemplate(t('flow.feedPreview.error'), { error }) };
    }
    if (pending.current?.id !== id) return;
    pending.current = null;
    setWork(next);
  };

  const analyze = (): Promise<void> => ask('analyze', () => rssApi.analyzeKinds({ url: address, providerUrl: provider, slot }), (result) => {
    if (result.status === 'kinds') return { kind: 'kinds', total: result.total, kinds: result.kinds, picked: [] };
    return result.status === 'error' ? { kind: 'error', message: result.message } : { kind: 'empty' };
  });

  const tryRules = (): Promise<void> => ask('try', () => rssApi.trySkip({ url: address, rules, providerUrl: provider, slot }), (result) => {
    if (result.status === 'items') return { kind: 'tried', items: result.items };
    return result.status === 'error' ? { kind: 'error', message: result.message } : { kind: 'empty' };
  });

  const stop = (): void => {
    drop();
    setWork({ kind: 'idle' });
  };

  const togglePick = (name: string, on: boolean): void => {
    setWork((current) => (current.kind !== 'kinds' ? current : {
      ...current,
      picked: on ? [...current.picked, name] : current.picked.filter((entry) => entry !== name),
    }));
  };

  const busy = work.kind === 'busy';

  return (
    <Stack gap="xs" data-feed-skip="">
      <AppTextarea
        label={label}
        placeholder={t('flow.skill.rss.skip.placeholder')}
        value={rules}
        onChange={(event) => onRulesChange(event.currentTarget.value)}
        autosize
        minRows={2}
        maxRows={8}
        resize="vertical"
        size="sm"
      />
      <Text fz="xs" c="var(--text-muted)" mt={-4}>{t('flow.skill.rss.skip.hint')}</Text>

      <Group gap="xs">
        <AppButton
          variant="light"
          size="compact-sm"
          leftSection={<ListChecks size={14} />}
          loading={busy && work.what === 'analyze'}
          disabled={!readable || busy}
          onClick={() => void analyze()}
          data-feed-skip-analyze=""
        >
          {t('flow.skill.rss.skip.analyze')}
        </AppButton>
        <AppButton
          variant="light"
          size="compact-sm"
          leftSection={<FlaskConical size={14} />}
          loading={busy && work.what === 'try'}
          disabled={!readable || !hasRules || busy}
          onClick={() => void tryRules()}
          data-feed-skip-try=""
        >
          {t('flow.skill.rss.skip.try')}
        </AppButton>
        {busy && (
          <AppButton variant="subtle" size="compact-sm" onClick={stop}>{t('dialog.cancel')}</AppButton>
        )}
      </Group>
      {!readable && <Text fz="xs" c="var(--text-muted)">{t('flow.skill.rss.skip.needsFeed')}</Text>}

      {busy && (
        <Group gap={6} wrap="nowrap">
          <Loader size={12} />
          <Text fz="xs" c="var(--text-muted)">
            {t(work.what === 'analyze' ? 'flow.skill.rss.skip.analyzing' : 'flow.skill.rss.skip.trying')}
          </Text>
        </Group>
      )}
      {work.kind === 'error' && <StatusLine tone="error">{work.message}</StatusLine>}
      {work.kind === 'empty' && <StatusLine tone="warning">{t('flow.feedPreview.empty')}</StatusLine>}

      {work.kind === 'kinds' && (
        <Stack gap={6} data-feed-skip-kinds="">
          <GroupHeader
            label={fillTemplate(t('flow.skill.rss.skip.kindsTitle'), { count: work.total.toLocaleString(locale) })}
            variant="plain"
          />
          {work.kinds.map((kind) => (
            <Box key={kind.name}>
              <Checkbox
                size="xs"
                checked={work.picked.includes(kind.name) || ruleLines.includes(kind.name)}
                disabled={ruleLines.includes(kind.name)}
                label={fillTemplate(t('flow.skill.rss.skip.kindLabel'), { name: kind.name, count: kind.count.toLocaleString(locale) })}
                onChange={(event) => togglePick(kind.name, event.currentTarget.checked)}
              />
              {kind.examples.length > 0 && (
                <Text fz="xs" c="var(--text-muted)" pl={26} lineClamp={2} style={KIND_EXAMPLE_STYLE}>
                  {kind.examples.join(t('flow.skill.rss.skip.exampleSeparator'))}
                </Text>
              )}
            </Box>
          ))}
          <Group gap="xs">
            <AppButton
              variant="filled"
              size="compact-sm"
              disabled={work.picked.length === 0}
              onClick={() => {
                onRulesChange(withPickedKinds(rules, work.picked));
                setWork({ kind: 'idle' });
              }}
            >
              {t('flow.skill.rss.skip.addPicked')}
            </AppButton>
            <AppButton variant="subtle" size="compact-sm" onClick={() => setWork({ kind: 'idle' })}>
              {t('dialog.cancel')}
            </AppButton>
          </Group>
        </Stack>
      )}

      {work.kind === 'tried' && (() => {
        const skipped = work.items.filter((item) => item.rule !== undefined);
        return (
          <Stack gap={4} data-feed-skip-tried="">
            <GroupHeader
              label={fillTemplate(t('flow.skill.rss.skip.triedTitle'), {
                skipped: skipped.length.toLocaleString(locale),
                total: work.items.length.toLocaleString(locale),
              })}
              variant="plain"
            />
            {skipped.map((item, index) => (
              <SkippedArticleRow key={`${index}:${item.link}`} item={item} locale={locale} t={t} />
            ))}
            <Text fz="xs" c="var(--text-muted)">{t('flow.skill.rss.skip.triedNote')}</Text>
          </Stack>
        );
      })()}

      {onProviderChange && hasRules && <JudgeModelPicker provider={provider} onChange={onProviderChange} t={t} />}
    </Stack>
  );
};

/** The model that judges, mounted only once there are rules to judge with (it reads the model list). */
const JudgeModelPicker: React.FC<{ provider: string; onChange: (value: string) => void; t: (key: string) => string }> = ({
  provider, onChange, t,
}) => {
  const picker = useStepProviderOptions(provider, t);
  return (
    <Stack gap={4}>
      <SelectDropdown
        label={t('flow.skill.rss.skip.provider')}
        options={picker.options}
        value={provider}
        onChange={onChange}
        error={picker.missingKey ? t('flow.skill.llm.providerMissing.hint') : undefined}
        maxDropdownHeight={picker.maxDropdownHeight}
        size="sm"
      />
      {provider === '' && <Text fz="xs" c="var(--text-muted)">{picker.currentHint}</Text>}
    </Stack>
  );
};
