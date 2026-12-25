import React, { useMemo } from 'react';
import { Stack, Text } from '@mantine/core';
import { Sparkles } from 'lucide-react';
import { AppButton } from '../../components/AppButton';
import { FLOW_TEMPLATES, type FlowTemplate, type TemplateCategory } from './examples';
import { TemplateRail } from './TemplateRail';

interface FlowTemplateGalleryProps {
  t: (key: string) => string;
  query: string;
  onPick: (template: FlowTemplate) => void;
  onDescribe: (words: string) => void;
}

const CATEGORIES: { key: TemplateCategory; labelKey: string; descKey: string }[] = [
  { key: 'hotkey', labelKey: 'flow.templates.category.hotkey', descKey: 'flow.templates.category.hotkey.desc' },
  { key: 'file', labelKey: 'flow.templates.category.file', descKey: 'flow.templates.category.file.desc' },
  { key: 'brief', labelKey: 'flow.templates.category.brief', descKey: 'flow.templates.category.brief.desc' },
  { key: 'alert', labelKey: 'flow.templates.category.alert', descKey: 'flow.templates.category.alert.desc' },
  { key: 'money', labelKey: 'flow.templates.category.money', descKey: 'flow.templates.category.money.desc' },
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
  t, query, onPick, onDescribe,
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
      {matches.length === 0 && (
        <Stack gap="sm" align="center" py="lg">
          <Text fz="sm" c="var(--text-muted)">{t('flow.templates.search.noMatch')}</Text>
          <AppButton size="xs" variant="default" leftSection={<Sparkles size={14} />} onClick={() => onDescribe(query.trim())}>
            {t('flow.generate')}
          </AppButton>
        </Stack>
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
