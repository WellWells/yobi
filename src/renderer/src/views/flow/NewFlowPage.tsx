import React, { useEffect, useRef, useState } from 'react';
import { Box, Group, Title } from '@mantine/core';
import { Download, Plus } from 'lucide-react';
import { ToolbarSearchInput } from '../../components/PanelToolbar';
import { COMPOSER_MAX_WIDTH } from '../../components/chat/ComposerLayout';
import { ComposerPill } from '../../components/chat/ComposerPill';
import { useScrollEdgeFade } from '../../hooks/useScrollEdgeFade';
import { useFlowStore } from '../../store/useFlowStore';
import type { FlowTemplate } from './examples';
import { FlowDescribe } from './FlowDescribe';
import { FlowTemplateGallery } from './FlowTemplateGallery';

interface NewFlowPageProps {
  shown: boolean;
  searchRef: React.Ref<HTMLInputElement>;
  t: (key: string) => string;
  onBlank: () => void;
  onImport: () => void;
  onPickTemplate: (template: FlowTemplate) => void;
  onOpenFlow: (flowId: string) => void;
}

export const NewFlowPage: React.FC<NewFlowPageProps> = ({ shown, searchRef, t, onBlank, onImport, onPickTemplate, onOpenFlow }) => {
  const [description, setDescription] = useState('');
  const [query, setQuery] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const fadeClass = useScrollEdgeFade(scrollRef);
  const asked = useFlowStore((s) => s.newFlowAsked);
  useEffect(() => {
    setQuery('');
    scrollRef.current?.scrollTo({ top: 0 });
  }, [asked]);
  const describe = (words: string): void => {
    setDescription(words);
    setQuery('');
    scrollRef.current?.querySelector('textarea')?.focus();
  };

  return (
    <Box ref={scrollRef} flex={1} display={shown ? undefined : 'none'} className={fadeClass} data-new-flow="" style={{ overflowY: 'auto' }}>
      {}
      <Box maw={COMPOSER_MAX_WIDTH} mx="auto" pt={8} pb={40}>
        <Title order={1} fz="var(--font-size-3xl)" fw={700} c="var(--mantine-color-text)" px={12}>
          {t('flow.newFlow')}
        </Title>
        <FlowDescribe
          t={t}
          description={description}
          onDescribe={setDescription}
          onOpenFlow={onOpenFlow}
          others={(
            <Group gap={2} wrap="nowrap" miw={0}>
              <ComposerPill icon={<Plus size={14} />} label={t('flow.templates.blank')} chevron={false} open={false} onClick={onBlank} />
              <ComposerPill icon={<Download size={14} />} label={t('flow.import')} chevron={false} open={false} onClick={onImport} />
            </Group>
          )}
        />
        <Box px={12} pt={20}>
          <Group justify="space-between" gap="sm" mb="md">
            <Title order={2} fz="var(--font-size-xl)" fw={600} c="var(--mantine-color-text)">{t('flow.home.featured')}</Title>
            <ToolbarSearchInput
              ref={searchRef}
              flex="0 1 220px"
              miw={140}
              value={query}
              onChange={setQuery}
              placeholder={t('flow.templates.search.placeholder')}
              clearLabel={t('flow.home.search.clear')}
            />
          </Group>
          <FlowTemplateGallery t={t} query={query} onPick={onPickTemplate} onDescribe={describe} />
        </Box>
      </Box>
    </Box>
  );
};
