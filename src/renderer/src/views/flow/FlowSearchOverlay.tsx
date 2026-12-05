import React, { useCallback, useMemo, useState } from 'react';
import { Badge, Group, Stack, Text } from '@mantine/core';
import { useShallow } from 'zustand/react/shallow';
import type { FlowDefinition } from '../../../../shared/types';
import { SearchPalette } from '../../components/SearchPalette';
import { useFlowStore } from '../../store/useFlowStore';
import { useFlowOutlineStore } from '../../store/useFlowOutlineStore';
import { useI18nStore } from '../../store/i18nStore';
import { useFlowFolderStore } from '../../store/flowFolderStore';
import { folderOfFlow } from './flowSidebarRows';
import { searchFlows } from './flowSearch';
import { FlowHitLine, hitHasLine } from './FlowHitLine';
import { useFlowSearchIndex } from './useFlowSearchIndex';

function flowKey(flow: FlowDefinition): string {
  return flow.id;
}

interface FlowSearchOverlayProps {
  opened: boolean;
  onClose: () => void;
}

export const FlowSearchOverlay: React.FC<FlowSearchOverlayProps> = ({ opened, onClose }) => {
  const t = useI18nStore((s) => s.t);
  const { flows, selectFlow } = useFlowStore(
    useShallow((s) => ({ flows: s.flows, selectFlow: s.selectFlow })),
  );
  const requestFind = useFlowOutlineStore((s) => s.requestFind);
  const folders = useFlowFolderStore((s) => s.folders);
  const [query, setQuery] = useState('');
  const index = useFlowSearchIndex(flows, opened);
  const searching = query.trim() !== '';
  const hits = useMemo(() => (searching ? searchFlows(flows, index, query) : null), [searching, flows, index, query]);
  const visibleFlows = useMemo(() => (hits ? flows.filter((flow) => hits.has(flow.id)) : flows), [flows, hits]);

  const openFlow = useCallback((flow: FlowDefinition) => {
    onClose();
    selectFlow(flow.id);
    const hit = hits?.get(flow.id);
    if (hit) requestFind({ flowId: flow.id, target: hit.place.target, query: query.trim(), stops: hit.stops });
  }, [onClose, selectFlow, hits, requestFind, query]);

  const renderRow = useCallback((flow: FlowDefinition) => {
    const folder = folderOfFlow(folders, flow.id);
    const hit = hits?.get(flow.id);
    return (
    <Stack gap={2}>
      <Text fz="var(--font-size-sm)" fw={500} lineClamp={1} c="var(--mantine-color-text)">
        {flow.name || t('flow.flowName')}
      </Text>
      <Group gap={4}>
        <Badge size="xs" variant="light">{t(`flow.trigger.${flow.trigger.type}`)}</Badge>
        {flow.extraTriggers && flow.extraTriggers.length > 0 && (
          <Badge size="xs" variant="light" color="gray">{`+${flow.extraTriggers.length}`}</Badge>
        )}
        <Text fz="var(--font-size-xs)" c="dimmed">
          {flow.steps.length} {t('flow.steps').toLowerCase()}
        </Text>
        {}
        {folder && <Text component="span" fz="var(--font-size-xs)" c="dimmed" truncate>{`· ${folder}`}</Text>}
      </Group>
      {hit && hitHasLine(hit) && <FlowHitLine flow={flow} hit={hit} t={t} />}
    </Stack>
    );
  }, [t, folders, hits]);

  return (
    <SearchPalette
      opened={opened}
      onClose={onClose}
      query={query}
      onQueryChange={setQuery}
      items={visibleFlows}
      getKey={flowKey}
      onSelect={openFlow}
      placeholder={t('flow.search.placeholder')}
      label={t('flow.search.tooltip')}
      emptyLabel={t('flow.search.empty')}
      renderRow={renderRow}
    />
  );
};
