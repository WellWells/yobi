import React, { useEffect, useRef, useState } from 'react';
import { Group, Stack, Text } from '@mantine/core';
import { Search } from 'lucide-react';
import { AppTextInput } from '../../components/AppTextInput';
import { AppButton } from '../../components/AppButton';
import { SelectDropdown } from '../../components/SelectDropdown';
import { rssApi } from '../../api/electronApi';
import { isValidUrlOrVar } from './skills/validation';
import { isPreviewableFeedUrl } from '../../../../shared/feedPreview';
import type { FeedCandidate } from '../../../../shared/types';
import { fillTemplate } from '../../../../shared/fillTemplate';

type DiscoverStatus = 'idle' | 'found' | 'notfound' | 'error';

export interface FeedUrlFieldProps {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  label: string;
  placeholder?: string;
  hint?: string;
  error?: string;
  t: (key: string) => string;
}

export const FeedUrlField: React.FC<FeedUrlFieldProps> = ({
  value, onChange, onBlur, label, placeholder, hint, error, t,
}) => {
  const urlError = !isValidUrlOrVar(value);
  const [discovering, setDiscovering] = useState(false);
  const [status, setStatus] = useState<DiscoverStatus>('idle');
  const [candidates, setCandidates] = useState<FeedCandidate[]>([]);
  const [discoverError, setDiscoverError] = useState('');
  const field = useRef({ value, onChange });
  field.current = { value, onChange };
  const search = useRef<symbol | null>(null);
  useEffect(() => () => { search.current = null; }, []);

  const setUrl = (next: string): void => {
    search.current = null;
    setDiscovering(false);
    onChange(next);
    setStatus('idle');
    setCandidates([]);
  };

  const fillUrl = (next: string): void => {
    field.current.onChange(next);
    setCandidates([]);
    setStatus('found');
  };

  const showError = (message: string): void => {
    setDiscoverError(message);
    setStatus('error');
  };

  const handleDiscover = async (): Promise<void> => {
    const mine = Symbol('search');
    search.current = mine;
    const current = (): boolean => search.current === mine && field.current.value === value;
    setDiscovering(true);
    setCandidates([]);
    setStatus('idle');
    try {
      const result = await rssApi.discoverFeed(value);
      if (!current()) return;
      if (result.status === 'none') setStatus('notfound');
      else if (result.status === 'error') showError(result.message);
      else if (result.feeds.length === 1) fillUrl(result.feeds[0].url);
      else setCandidates(result.feeds);
    } catch (err) {
      if (current()) showError(fillTemplate(t('flow.skill.rss.discover.error'), { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      if (search.current === mine) setDiscovering(false);
    }
  };

  return (
    <Stack gap={6}>
      <AppTextInput
        label={label}
        placeholder={placeholder ?? t('flow.skill.rss.url.placeholder')}
        value={value}
        onChange={(e) => setUrl(e.currentTarget.value)}
        onBlur={onBlur}
        size="sm"
        error={error ?? (urlError ? t('flow.skill.rss.url.error') : undefined)}
      />

      <Group gap="xs">
        <AppButton
          variant="light"
          size="xs"
          leftSection={<Search size={14} />}
          loading={discovering}
          disabled={!isPreviewableFeedUrl(value)}
          onClick={() => void handleDiscover()}
        >
          {t('flow.skill.rss.discover')}
        </AppButton>
      </Group>

      {candidates.length > 1 && (
        <SelectDropdown
          label={t('flow.skill.rss.discover.pick')}
          placeholder={t('flow.skill.rss.discover.pick')}
          value={null}
          options={candidates.map((c) => ({
            value: c.url,
            label: c.title ? `${c.title} — ${c.url}` : c.url,
          }))}
          onChange={fillUrl}
          size="sm"
        />
      )}

      {status === 'found' && (
        <Text fz="xs" c="var(--success-text)">{t('flow.skill.rss.discover.found')}</Text>
      )}
      {status === 'notfound' && (
        <Text fz="xs" c="var(--warning-text)">{t('flow.skill.rss.discover.notFound')}</Text>
      )}
      {status === 'error' && (
        <Text fz="xs" c="var(--error-text)">{discoverError}</Text>
      )}

      <Text fz="xs" c="dimmed">{t('flow.skill.rss.discover.hint')}</Text>
      {hint && <Text fz="xs" c="dimmed">{hint}</Text>}
    </Stack>
  );
};
