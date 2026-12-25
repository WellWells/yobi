import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Divider, Group, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import { Menu } from '../../components/AppMenu';
import {
  ArrowUpDown, Check, ListFilter, Plus, Search, Sparkles, Workflow,
} from 'lucide-react';
import type { FlowDefinition, TriggerType } from '../../../../shared/types';
import type { FlowFolder } from '../../../../shared/flowFolders';
import { AppButton } from '../../components/AppButton';
import { GroupHeader } from '../../components/GroupHeader';
import { ToolbarIconButton, ToolbarSearchInput } from '../../components/PanelToolbar';
import { Z_POPOVER } from '../../config/zLayers';
import { useScrollEdgeFade } from '../../hooks/useScrollEdgeFade';
import { isComposingKey } from '../../utils/imeKeys';
import { useFlowStore } from '../../store/useFlowStore';
import { useFlowOutlineStore } from '../../store/useFlowOutlineStore';
import { homeGroupKey, useFlowFolderStore } from '../../store/flowFolderStore';
import { searchFlows } from './flowSearch';
import { useFlowSearchIndex } from './useFlowSearchIndex';
import type { FlowTemplate } from './examples';
import { FlowCard, TRIGGER_ICON, TemplateCard } from './FlowHomeCards';
import {
  featuredTemplates, filterFlows, groupByCategory, sortFlows, triggerKindsOf,
} from './flowHomeModel';
import type { FlowHomeFilter, FlowHomeSort, FlowHomeStatus } from './flowHomeModel';
import { flowRowStatus } from './flowRowStatus';
import { attentionOf } from './flowSidebarRows';
import { FlowHomeGroupHeader } from './FlowHomeGroupHeader';
import { useFlowLastRuns, useFlowNextRuns } from './useFlowRowFacts';

const TWO_CARDS_FROM = '520px';
const NO_FILTER: FlowHomeFilter = { status: 'all', kinds: [] };
const SORTS: readonly FlowHomeSort[] = ['order', 'name', 'lastRun'];
const STATUSES: readonly FlowHomeStatus[] = ['all', 'enabled', 'disabled'];

interface FlowHomeProps {
  flows: FlowDefinition[];
  folders: FlowFolder[];
  t: (key: string) => string;
  locale: string;
  onSmartSort?: () => void;
  onOpenFlow: (flowId: string) => void;
  onRunFlow: (flowId: string) => void;
  onStopFlow: (flowId: string) => void;
  onRunFolder: (name: string) => void;
  onStopFolder: (name: string) => void;
  onNewFlow: () => void;
  onPickTemplate: (template: FlowTemplate) => void;
}

export const FlowHome: React.FC<FlowHomeProps> = ({
  flows, folders, t, locale, onSmartSort, onOpenFlow, onRunFlow, onStopFlow, onRunFolder, onStopFolder,
  onNewFlow, onPickTemplate,
}) => {
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [filter, setFilter] = useState<FlowHomeFilter>(NO_FILTER);
  const [sort, setSort] = useState<FlowHomeSort>('order');
  const searchRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fadeClass = useScrollEdgeFade(scrollRef);
  const lastRuns = useFlowLastRuns();
  const nextRuns = useFlowNextRuns();
  const runningFlowIds = useFlowStore((s) => s.runningFlowIds);
  const homeClosed = useFlowFolderStore((s) => s.homeClosed);
  const toggleHomeClosed = useFlowFolderStore((s) => s.toggleHomeClosed);
  const folderRuns = useFlowFolderStore((s) => s.runs);
  const showSearch = searchOpen || query !== '';

  useEffect(() => {
    if (searchOpen) searchRef.current?.focus();
  }, [searchOpen]);

  const compareNames = useMemo(() => new Intl.Collator(locale, { numeric: true, sensitivity: 'base' }).compare, [locale]);
  const searching = query.trim() !== '';
  const searchIndex = useFlowSearchIndex(flows, searching);
  const hits = useMemo(() => (searching ? searchFlows(flows, searchIndex, query) : null), [searching, flows, searchIndex, query]);
  const requestFind = useFlowOutlineStore((s) => s.requestFind);
  const openFlow = (flowId: string): void => {
    onOpenFlow(flowId);
    const hit = hits?.get(flowId);
    if (hit) requestFind({ flowId, target: hit.place.target, query: query.trim(), stops: hit.stops });
  };
  const groups = useMemo(() => {
    const shown = sortFlows(
      filterFlows(flows, filter, hits),
      sort,
      (id) => (lastRuns[id] ? Date.parse(lastRuns[id].at) : undefined),
      compareNames,
    );
    return groupByCategory(shown, folders, compareNames);
  }, [flows, folders, hits, filter, sort, lastRuns, compareNames]);
  const kinds = useMemo(() => [...new Set(flows.flatMap(triggerKindsOf))], [flows]);
  const featured = useMemo(() => featuredTemplates(), []);
  const filtered = filter.status !== 'all' || filter.kinds.length > 0;
  const allOpen = searching || filtered;
  const shownCount = groups.reduce((sum, group) => sum + group.flows.length, 0);

  const closeSearch = (): void => {
    setQuery('');
    setSearchOpen(false);
  };
  const toggleKind = (kind: TriggerType): void => setFilter((current) => ({
    ...current,
    kinds: current.kinds.includes(kind) ? current.kinds.filter((each) => each !== kind) : [...current.kinds, kind],
  }));

  const toolbar = (
    <Group gap={4} wrap="nowrap">
      {showSearch ? (
        <ToolbarSearchInput
          ref={searchRef}
          flex="0 1 220px"
          miw={140}
          value={query}
          onChange={setQuery}
          placeholder={t('flow.home.search')}
          clearLabel={t('flow.home.search.clear')}
          onKeyDown={(e) => { if (!isComposingKey(e.nativeEvent) && e.key === 'Escape') { e.preventDefault(); closeSearch(); } }}
        />
      ) : (
        <ToolbarIconButton icon={Search} label={t('flow.home.search')} onClick={() => setSearchOpen(true)} />
      )}
      <Menu position="bottom-end" offset={4} withinPortal zIndex={Z_POPOVER} closeOnItemClick={false}>
        <Menu.Target>
          <ToolbarIconButton icon={ListFilter} label={t('flow.home.filter')} active={filtered} onClick={() => undefined} />
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Label>{t('flow.home.filter.status')}</Menu.Label>
          {STATUSES.map((status) => (
            <Menu.Item
              key={status}
              rightSection={filter.status === status ? <Check size={13} /> : null}
              onClick={() => setFilter((current) => ({ ...current, status }))}
            >
              {t(`flow.home.filter.status.${status}`)}
            </Menu.Item>
          ))}
          <Menu.Divider />
          <Menu.Label>{t('flow.home.filter.trigger')}</Menu.Label>
          {kinds.map((kind) => {
            const Icon = TRIGGER_ICON[kind];
            return (
              <Menu.Item
                key={kind}
                leftSection={<Icon size={13} />}
                rightSection={filter.kinds.includes(kind) ? <Check size={13} /> : null}
                onClick={() => toggleKind(kind)}
              >
                {t(`flow.trigger.${kind}`)}
              </Menu.Item>
            );
          })}
          {filtered && (
            <>
              <Menu.Divider />
              <Menu.Item onClick={() => setFilter(NO_FILTER)}>{t('flow.home.filter.clear')}</Menu.Item>
            </>
          )}
        </Menu.Dropdown>
      </Menu>
      <Menu position="bottom-end" offset={4} withinPortal zIndex={Z_POPOVER}>
        <Menu.Target>
          <ToolbarIconButton icon={ArrowUpDown} label={t('flow.home.sort')} onClick={() => undefined} />
        </Menu.Target>
        <Menu.Dropdown>
          {SORTS.map((each) => (
            <Menu.Item key={each} rightSection={sort === each ? <Check size={13} /> : null} onClick={() => setSort(each)}>
              {t(`flow.home.sort.${each}`)}
            </Menu.Item>
          ))}
        </Menu.Dropdown>
      </Menu>
      {onSmartSort && <ToolbarIconButton icon={Sparkles} label={t('flow.folder.sort.title')} onClick={onSmartSort} />}
      {}
      <AppButton size="xs" variant="default" leftSection={<Plus size={14} />} ml={4} onClick={onNewFlow}>
        {t('flow.newFlow')}
      </AppButton>
    </Group>
  );

  const renderFlows = (): React.ReactNode => {
    if (flows.length === 0) {
      return (
        <Stack gap="xl">
          <Stack gap="sm" align="center" py="xl">
            <Box c="var(--text-muted)"><Workflow size={72} strokeWidth={1} aria-hidden /></Box>
            <Text fz="sm" c="var(--text-muted)">{t('flow.home.none')}</Text>
            <AppButton size="xs" variant="default" leftSection={<Plus size={14} />} onClick={onNewFlow}>
              {t('flow.newFlow')}
            </AppButton>
          </Stack>
          <Divider />
          <Stack gap="sm">
            <GroupHeader variant="plain" label={t('flow.home.featured')} />
            <SimpleGrid type="container" cols={{ base: 1, [TWO_CARDS_FROM]: 2 }} spacing={10} verticalSpacing={10}>
              {featured.map((template) => (
                <TemplateCard key={template.key} template={template} t={t} locale={locale} onPick={onPickTemplate} />
              ))}
            </SimpleGrid>
          </Stack>
        </Stack>
      );
    }
    if (shownCount === 0) {
      return <Text fz="sm" c="var(--text-muted)" ta="center" py="xl">{t('flow.home.noMatch')}</Text>;
    }
    const grouped = groups.some((group) => group.name !== null);
    const isRunning = (flowId: string): boolean => runningFlowIds.includes(flowId);
    const isProblem = (flowId: string): boolean => ['error', 'warning'].includes(flowRowStatus({ last: lastRuns[flowId] }, t)?.tone ?? '');
    return (
      <Stack gap="lg">
        {groups.map((group) => {
          const { name } = group;
          const open = !grouped || allOpen || !homeClosed.has(homeGroupKey(name));
          const folder = name === null ? undefined : folders.find((each) => each.name === name);
          const run = name === null ? null : folderRuns[homeGroupKey(name)] ?? null;
          return (
            <Stack key={name ?? ''} gap="sm">
              {grouped && (
                <FlowHomeGroupHeader
                  label={name ?? t('flow.home.uncategorized')}
                  count={group.flows.length}
                  open={open}
                  attention={attentionOf(group.flows.map((flow) => flow.id), group.flows, isProblem, isRunning)}
                  run={run}
                  t={t}
                  onToggle={() => toggleHomeClosed(name)}
                  {...(folder ? { onRun: () => onRunFolder(folder.name), onStop: () => onStopFolder(folder.name) } : {})}
                />
              )}
              {open && (
                <SimpleGrid type="container" cols={{ base: 1, [TWO_CARDS_FROM]: 2 }} spacing={10} verticalSpacing={10}>
                  {group.flows.map((flow) => (
                    <FlowCard
                      key={flow.id}
                      flow={flow}
                      status={flowRowStatus({ last: lastRuns[flow.id], next: nextRuns[flow.id] }, t)}
                      running={isRunning(flow.id)}
                      t={t}
                      hit={hits?.get(flow.id)}
                      onOpen={() => openFlow(flow.id)}
                      onRun={() => onRunFlow(flow.id)}
                      onStop={() => onStopFlow(flow.id)}
                    />
                  ))}
                </SimpleGrid>
              )}
            </Stack>
          );
        })}
      </Stack>
    );
  };

  return (
    <Box ref={scrollRef} flex={1} className={fadeClass} style={{ overflowY: 'auto' }}>
      <Box maw={880} mx="auto" px={32} pt={8} pb={40}>
        <Group justify="space-between" wrap="wrap" gap="sm" mb={12}>
          <Title order={1} fz="var(--font-size-3xl)" fw={700} c="var(--mantine-color-text)">
            {t('nav.flow')}
          </Title>
          {}
          {flows.length > 0 && toolbar}
        </Group>
        <Divider mb="lg" />
        {renderFlows()}
      </Box>
    </Box>
  );
};
