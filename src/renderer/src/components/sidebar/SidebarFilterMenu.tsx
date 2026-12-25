import React from 'react';
import { Box, Group, Text } from '@mantine/core';
import { Menu as MMenu } from '../AppMenu';
import { CalendarDays, ListFilter } from 'lucide-react';
import { CONVERSATION_SORTS, isConversationSort } from '../../../../shared/sidebarView';
import type { ModelIcon } from '../../config/models';
import { useSidebarViewStore } from '../../store/sidebarViewStore';
import { MenuSwitchItem } from '../chat/MenuChoiceItem';
import { SectionActionButton } from './SectionActionButton';

const ALL_MODELS = '';
const MODEL_ICON_SIZE = 14;

interface SidebarFilterMenuProps {
  providers: readonly string[];
  providerFilter: string | null;
  onProviderFilter: (provider: string | null) => void;
  providerIcon: (provider: string) => ModelIcon;
  t: (key: string) => string;
}

export const SidebarFilterMenu: React.FC<SidebarFilterMenuProps> = ({
  providers, providerFilter, onProviderFilter, providerIcon, t,
}) => {
  const view = useSidebarViewStore((s) => s.view);
  const setSidebarView = useSidebarViewStore((s) => s.setSidebarView);
  return (
    <MMenu position="bottom-end" offset={4} withinPortal shadow="md" width={220}>
      <MMenu.Target>
        <SectionActionButton
          icon={ListFilter}
          label={t('sidebar.view.filter')}
          active={providerFilter !== null}
          onClick={() => undefined}
        />
      </MMenu.Target>
      <MMenu.Dropdown>
        <MMenu.Label>{t('sidebar.view.sortBy')}</MMenu.Label>
        <MMenu.RadioGroup
          value={view.sort}
          onChange={(value) => { if (isConversationSort(value)) setSidebarView({ sort: value }); }}
        >
          {CONVERSATION_SORTS.map((sort) => (
            <MMenu.RadioItem key={sort} value={sort}>{t(`sidebar.view.sort.${sort}`)}</MMenu.RadioItem>
          ))}
        </MMenu.RadioGroup>
        <MenuSwitchItem
          checked={view.groupByDate}
          onClick={() => setSidebarView({ groupByDate: !view.groupByDate })}
          icon={<CalendarDays size={14} />}
          label={t('sidebar.view.groupByDate')}
        />
        {providers.length > 1 && (
          <>
            <MMenu.Divider />
            <MMenu.Label>{t('sidebar.view.model')}</MMenu.Label>
            <MMenu.RadioGroup
              value={providerFilter ?? ALL_MODELS}
              onChange={(value) => onProviderFilter(value === ALL_MODELS ? null : value)}
            >
              <MMenu.RadioItem value={ALL_MODELS} closeMenuOnClick>
                <Group gap={8} wrap="nowrap">
                  <Box w={MODEL_ICON_SIZE} style={{ flexShrink: 0 }} />
                  <Text fz="inherit" truncate>{t('sidebar.view.allModels')}</Text>
                </Group>
              </MMenu.RadioItem>
              {providers.map((provider) => {
                const Icon = providerIcon(provider);
                return (
                  <MMenu.RadioItem key={provider} value={provider} closeMenuOnClick>
                    <Group gap={8} wrap="nowrap">
                      <Icon size={MODEL_ICON_SIZE} />
                      <Text fz="inherit" truncate>{provider}</Text>
                    </Group>
                  </MMenu.RadioItem>
                );
              })}
            </MMenu.RadioGroup>
          </>
        )}
      </MMenu.Dropdown>
    </MMenu>
  );
};
