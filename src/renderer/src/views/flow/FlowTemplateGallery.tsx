import React, { useMemo } from 'react';
import { Button, Group, Stack, Text } from '@mantine/core';
import { Plus, Search, Sparkles } from 'lucide-react';
import { AppTextInput } from '../../components/AppTextInput';
import { FLOW_TEMPLATES, type FlowTemplate, type TemplateCategory } from './examples';
import { TemplateRail } from './TemplateRail';

interface FlowTemplateGalleryProps {
  t: (key: string) => string;
  query: string;
  onQueryChange?: (query: string) => void;
  onPick: (template: FlowTemplate) => void;
  onBlank: () => void;
  onGenerate: (seed: string) => void;
}

const CATEGORIES: { key: TemplateCategory; labelKey: string; descKey: string }[] = [
  { key: 'hotkey', labelKey: 'flow.templates.category.hotkey', descKey: 'flow.templates.category.hotkey.desc' },
  { key: 'file', labelKey: 'flow.templates.category.file', descKey: 'flow.templates.category.file.desc' },
  { key: 'brief', labelKey: 'flow.templates.category.brief', descKey: 'flow.templates.category.brief.desc' },
  { key: 'follow', labelKey: 'flow.templates.category.follow', descKey: 'flow.templates.category.follow.desc' },
  { key: 'chats', labelKey: 'flow.templates.category.chats', descKey: 'flow.templates.category.chats.desc' },
  { key: 'command', labelKey: 'flow.templates.category.command', descKey: 'flow.templates.category.command.desc' },
];

function haystack(tpl: FlowTemplate, t: (key: string) => string): string {
  return [
    t(tpl.titleKey),
    t(tpl.descKey),
    tpl.command ?? '',
    tpl.primarySkill,
    t(`flow.skill.${tpl.primarySkill}`),
  ].join(' ').toLowerCase();
}

export const FlowTemplateGallery: React.FC<FlowTemplateGalleryProps> = ({
  t, query, onQueryChange, onPick, onBlank, onGenerate,
}) => {
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return FLOW_TEMPLATES;
    const terms = q.split(/\s+/);
    return FLOW_TEMPLATES.filter((tpl) => {
      const text = haystack(tpl, t);
      return terms.every((term) => text.includes(term));
    });
  }, [query, t]);

  const byCategory = useMemo(() => {
    const groups = new Map<TemplateCategory, FlowTemplate[]>();
    for (const tpl of matches) {
      const list = groups.get(tpl.category) ?? [];
      list.push(tpl);
      groups.set(tpl.category, list);
    }
    return groups;
  }, [matches]);

  return (
    <Stack gap="lg">
      <Stack gap="sm">
        {onQueryChange && (
          <AppTextInput
            autoFocus
            aria-label={t('flow.templates.search.placeholder')}
            value={query}
            onChange={(e) => onQueryChange(e.currentTarget.value)}
            placeholder={t('flow.templates.search.placeholder')}
            leftSection={<Search size={14} />}
            tone="tertiary"
          />
        )}

        {}
        <Group gap="xs">
          <Button variant="default" size="xs" leftSection={<Plus size={14} />} onClick={onBlank}>
            {t('flow.templates.blank')}
          </Button>
          <Button
            variant="default"
            size="xs"
            leftSection={<Sparkles size={14} />}
            onClick={() => onGenerate(matches.length === 0 ? query.trim() : '')}
          >
            {t('flow.generate')}
          </Button>
        </Group>
      </Stack>

      {matches.length === 0 && (
        <Text fz="sm" c="var(--text-muted)" ta="center" py="lg">
          {t('flow.templates.search.noMatch')}
        </Text>
      )}

      {CATEGORIES.map(({ key, labelKey, descKey }) => {
        const templates = byCategory.get(key) ?? [];
        if (templates.length === 0) return null;
        return (
          <TemplateRail
            key={key}
            label={t(labelKey)}
            blurb={t(descKey)}
            templates={templates}
            t={t}
            onPick={onPick}
          />
        );
      })}
    </Stack>
  );
};
