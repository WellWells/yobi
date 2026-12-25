import React, { useMemo, useState } from 'react';
import { Divider, Group, Text } from '@mantine/core';
import { Menu } from '../AppMenu';
import { BookLock, Check, ChevronRight, Files, Globe, Library, MessageSquare, Plug, Waypoints, X } from 'lucide-react';
import type { ChatMode } from '../../config/chatModes';
import { renderCandidateIcon } from '../../config/connectorIcons';
import { connectorTitle } from '../../../../shared/builtinConnectors';
import type { KeywordCandidate } from '../../../../shared/connectorKeywords';
import { ComposerPill } from './ComposerPill';
import { MenuChoiceItem } from './MenuChoiceItem';
import { composerMenuPosition, type MenuDirection } from './composerMenuDirection';
import { fillTemplate } from '../../../../shared/fillTemplate';

export interface ModeChoices {
  value: ChatMode;
  onChangeMode: (mode: ChatMode) => void;
  web: boolean;
  onToggleWeb: () => void;
  connectors: KeywordCandidate[];
  activeConnectorIds: readonly string[];
  onToggleConnector: (id: string) => void;
  knowledgeOnly?: boolean;
  onSetKnowledgeOnly?: (on: boolean) => void;
  knowledgeFileCount?: number;
  onWholeKnowledge?: () => void;
}

interface ModeDropdownProps extends ModeChoices {
  t: (key: string) => string;
  menuDirection: MenuDirection;
}

const MENU_WIDTH = 300;
const CONNECTOR_LIST_STYLE = { width: 220, maxHeight: 320, overflowY: 'auto' } as const;
const NAMES_IN_PILL = 2;

function pillLabel(
  base: string,
  names: string[],
  separator: string,
  overflowLabel: (count: number) => string,
): string {
  if (names.length === 0) return base;
  const shown = names.slice(0, NAMES_IN_PILL).join(separator);
  const rest = names.length - NAMES_IN_PILL;
  return `${base} · ${shown}${rest > 0 ? ` ${overflowLabel(rest)}` : ''}`;
}

export function modeSummary(
  { value, web, connectors, activeConnectorIds, knowledgeOnly = false, knowledgeFileCount = 0 }: ModeChoices,
  t: (key: string) => string,
): { icon: typeof MessageSquare; label: string } {
  const active = connectors.filter((connector) => activeConnectorIds.includes(connector.id));
  const names = knowledgeOnly
    ? [
      ...active.filter((connector) => connector.knowledge).map((connector) => connectorTitle(connector, t)),
      ...(knowledgeFileCount > 0 ? [fillTemplate(t('chat.mode.knowledgeFiles.count'), { count: String(knowledgeFileCount) })] : []),
    ]
    : [...(web ? [t('chat.capability.web.label')] : []), ...active.map((connector) => connectorTitle(connector, t))];
  return {
    icon: knowledgeOnly ? Library : value === 'agent' ? Waypoints : MessageSquare,
    label: pillLabel(
      t(knowledgeOnly ? 'chat.mode.knowledgeOnly.label' : value === 'agent' ? 'chat.mode.agent.label' : 'chat.mode.chat.label'),
      names,
      t('common.listSeparator'),
      (count) => fillTemplate(t('chat.mode.connectors.more'), { count: String(count) }),
    ),
  };
}

interface CandidateSubmenuProps {
  icon: React.ReactNode;
  title: string;
  clearLabel: string;
  items: KeywordCandidate[];
  activeIds: readonly string[];
  onToggle: (id: string) => void;
  menuDirection: MenuDirection;
  extra?: React.ReactNode;
  t: (key: string) => string;
}

const CandidateSubmenu: React.FC<CandidateSubmenuProps> = ({ icon, title, clearLabel, items, activeIds, onToggle, menuDirection, extra, t }) => {
  if (items.length === 0) return null;
  const active = items.filter((item) => activeIds.includes(item.id));
  return (
    <Menu.Sub position={menuDirection === 'up' ? 'right-end' : 'right-start'}>
      <Menu.Sub.Target>
        <Menu.Sub.Item
          leftSection={icon}
          rightSection={
            <Group gap={6} wrap="nowrap">
              {active.length > 0 && (
                <Text span fz="var(--font-size-sm)" c="var(--mantine-color-accent-text)">
                  {active.length}
                </Text>
              )}
              <ChevronRight size={14} color="var(--mantine-color-dimmed)" />
            </Group>
          }
        >
          <Text fz="var(--font-size-md)" fw={active.length > 0 ? 600 : 400} lh={1.3}>
            {title}
          </Text>
        </Menu.Sub.Item>
      </Menu.Sub.Target>

      <Menu.Sub.Dropdown style={CONNECTOR_LIST_STYLE}>
        {items.map((item) => {
          const isActive = activeIds.includes(item.id);
          return (
            <MenuChoiceItem
              key={item.id}
              kind="checkbox"
              checked={isActive}
              onClick={() => onToggle(item.id)}
              icon={renderCandidateIcon(item, 15)}
              iconTop
              rightSection={isActive ? <Check size={13} color="var(--mantine-color-accent-text)" /> : null}
            >
              <Text fz="var(--font-size-md)" fw={isActive ? 600 : 400} lh={1.3}>
                {connectorTitle(item, t)}
              </Text>
            </MenuChoiceItem>
          );
        })}
        {active.length > 0 && (
          <>
            <Divider my={4} color="var(--mantine-color-default-border)" />
            {extra}
            <Menu.Item leftSection={<X size={15} />} onClick={() => active.forEach((item) => onToggle(item.id))}>
              <Text fz="var(--font-size-md)" lh={1.3}>
                {clearLabel}
              </Text>
            </Menu.Item>
          </>
        )}
      </Menu.Sub.Dropdown>
    </Menu.Sub>
  );
};

export const ModeDropdown: React.FC<ModeDropdownProps> = ({
  value,
  onChangeMode,
  web,
  onToggleWeb,
  connectors,
  activeConnectorIds,
  onToggleConnector,
  knowledgeOnly = false,
  onSetKnowledgeOnly,
  knowledgeFileCount = 0,
  onWholeKnowledge,
  t,
  menuDirection,
}) => {
  const [open, setOpen] = useState(false);
  const servers = useMemo(() => connectors.filter((connector) => !connector.knowledge), [connectors]);
  const bases = useMemo(() => connectors.filter((connector) => connector.knowledge), [connectors]);
  const { label } = modeSummary(
    { value, onChangeMode, web, onToggleWeb, connectors, activeConnectorIds, onToggleConnector, knowledgeOnly, knowledgeFileCount },
    t,
  );
  const onlyRow = onSetKnowledgeOnly ? (
    <MenuChoiceItem
      kind="checkbox"
      checked={knowledgeOnly}
      onClick={() => onSetKnowledgeOnly(!knowledgeOnly)}
      icon={<BookLock size={15} />}
      iconTop
      rightSection={knowledgeOnly ? <Check size={13} color="var(--mantine-color-accent-text)" /> : null}
    >
      <Text fz="var(--font-size-md)" fw={knowledgeOnly ? 600 : 400} lh={1.3}>
        {t('chat.mode.knowledgeOnly.toggle')}
      </Text>
      <Text fz="var(--font-size-sm)" c="var(--mantine-color-dimmed)" lh={1.4} mt={2}>
        {t('chat.mode.knowledgeOnly.description')}
      </Text>
    </MenuChoiceItem>
  ) : null;
  const wholeRow = knowledgeOnly && knowledgeFileCount > 0 && onWholeKnowledge ? (
    <Menu.Item onClick={onWholeKnowledge} leftSection={<Files size={15} />}>
      <Text fz="var(--font-size-md)" lh={1.3}>{t('chat.mode.knowledgeFiles.whole')}</Text>
      <Text fz="var(--font-size-sm)" c="var(--mantine-color-dimmed)" lh={1.4} mt={2}>
        {fillTemplate(t('chat.mode.knowledgeFiles.description'), { count: String(knowledgeFileCount) })}
      </Text>
    </Menu.Item>
  ) : null;
  const agentOn = value === 'agent';

  return (
    <Menu
      opened={open}
      onChange={setOpen}
      position={composerMenuPosition(menuDirection, 'start')}
      offset={6}
      withinPortal
      zIndex={20}
      closeOnItemClick={false}
      styles={{
        dropdown: {
          background: 'var(--mantine-color-default)',
          borderColor: 'var(--mantine-color-default-border)',
          width: MENU_WIDTH,
          maxWidth: '100%',
        },
        itemSection: {
          alignSelf: 'flex-start',
          marginTop: 2,
        },
      }}
    >
      <Menu.Target>
        <ComposerPill
          label={label}
          open={open}
          onClick={() => setOpen((prev) => !prev)}
        />
      </Menu.Target>

      <Menu.Dropdown>
        {}
        <MenuChoiceItem
          kind="checkbox"
          checked={agentOn}
          onClick={() => onChangeMode(agentOn ? 'chat' : 'agent')}
          icon={<Waypoints size={15} />}
          iconTop
          rightSection={agentOn ? <Check size={13} color="var(--mantine-color-accent-text)" /> : null}
        >
          <Text fz="var(--font-size-md)" fw={agentOn ? 600 : 400} lh={1.3}>
            {t('chat.mode.agent.label')}
          </Text>
          <Text fz="var(--font-size-sm)" c="var(--mantine-color-dimmed)" lh={1.4} mt={2}>
            {t('chat.mode.agent.description')}
          </Text>
        </MenuChoiceItem>

        <Divider my={4} color="var(--mantine-color-default-border)" />

        <MenuChoiceItem
          kind="checkbox"
          checked={web}
          onClick={onToggleWeb}
          icon={<Globe size={15} />}
          iconTop
          rightSection={web ? <Check size={13} color="var(--mantine-color-accent-text)" /> : null}
        >
          <Text fz="var(--font-size-md)" fw={web ? 600 : 400} lh={1.3}>
            {t('chat.capability.web.label')}
          </Text>
        </MenuChoiceItem>

        {}
        <CandidateSubmenu
          icon={<Plug size={15} />}
          title={t('chat.mode.connectors.title')}
          clearLabel={t('chat.mode.connectors.clear')}
          items={servers}
          activeIds={activeConnectorIds}
          onToggle={onToggleConnector}
          menuDirection={menuDirection}
          t={t}
        />
        <CandidateSubmenu
          icon={<Library size={15} />}
          title={t('chat.mode.knowledge.title')}
          clearLabel={t('chat.mode.knowledge.clear')}
          items={bases}
          activeIds={activeConnectorIds}
          onToggle={onToggleConnector}
          menuDirection={menuDirection}
          extra={onlyRow || wholeRow ? <>{onlyRow}{wholeRow}</> : null}
          t={t}
        />
      </Menu.Dropdown>
    </Menu>
  );
};
