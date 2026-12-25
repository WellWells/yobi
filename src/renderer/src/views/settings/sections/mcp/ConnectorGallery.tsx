import React, { useMemo, useState } from 'react';
import { Box, Chip, Group, SimpleGrid, Text } from '@mantine/core';
import { Plus, Search } from 'lucide-react';
import { isWebClient } from '../../../../utils/webClient';
import { AtComputer, SectionCard, SectionNote, SectionTools } from '../../components';
import { AppButton } from '../../../../components/AppButton';
import { AppTextInput } from '../../../../components/AppTextInput';
import { GroupHeader } from '../../../../components/GroupHeader';
import { WebDialog } from '../../../../components/WebDialog';
import { BuiltinConnectorCard } from './BuiltinConnectorCard';
import { ConnectorCard } from './ConnectorCard';
import { commandClashLines } from './CommandClashNotice';
import { ConnectorFormModal } from './ConnectorFormModal';
import { ConnectorToolsModal } from './ConnectorToolsModal';
import { builtinConnectorSpecs } from './builtinConnectorSpecs';
import { addedFirst, builtinTile, buildTiles, matchesFilter, matchesQuery } from './connectorTiles';
import { connectorBotAccess } from './connectorBotAccess';
import { MCP_CATEGORIES } from '../../../../../../shared/mcpCatalog';
import type { useMcpServers } from '../../hooks/useMcpServers';
import { useMcpCommandAssignment } from '../../../../hooks/useMcpCommands';
import type { McpServerView } from '../../../../../../shared/types';
import { BotAccessCaption } from '../BotAccessCaption';
import type { BotRoster } from '../botPermissionsView';
import { fillTemplate } from '../../../../../../shared/fillTemplate';

type McpServers = ReturnType<typeof useMcpServers>;

const TWO_TILES_FROM = '600px';
const FULL_ROW: React.CSSProperties = { gridColumn: '1 / -1' };

const FILTER_CHIP_STYLES = {
  iconWrapper: { display: 'none' },
  label: { paddingInline: 10 },
} as const;

interface Props {
  mcp: McpServers;
  roster: BotRoster;
  t: (key: string) => string;
  sectionGap: number;
}

interface ListItem {
  key: string;
  added: boolean;
  shown: boolean;
  node: React.ReactNode;
}

export const ConnectorGallery: React.FC<Props> = ({ mcp, roster, t, sectionGap }) => {
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<McpServerView | null>(null);
  const [toolsFor, setToolsFor] = useState<string | null>(null);
  const [mailboxesVersion, setMailboxesVersion] = useState(0);

  const tiles = useMemo(() => buildTiles(mcp.servers, t, window.electronAPI.showsUntried), [mcp.servers, t]);
  const botAccess = useMemo(
    () => connectorBotAccess(roster, mcp.servers.map((server) => server.id), t),
    [roster, mcp.servers, t],
  );
  const commandAssignment = useMcpCommandAssignment();
  const commandNoticeFor = (serverId: string): string[] => commandClashLines(serverId, commandAssignment, t);
  const toolsServer = mcp.servers.find((s) => s.id === toolsFor) ?? null;
  const connectedCount = mcp.servers.filter((s) => s.status === 'connected').length;

  const builtins = builtinConnectorSpecs(t, mailboxesVersion, () => setMailboxesVersion((n) => n + 1));

  const builtinItems: ListItem[] = builtins.map((spec) => {
    const tile = builtinTile(spec.id, mcp.servers, spec.title, spec.description);
    return {
      key: spec.id,
      added: Boolean(tile.server),
      shown: matchesFilter(tile, filter) && matchesQuery(tile, query),
      node: (
        <BuiltinConnectorCard
          mcp={mcp}
          t={t}
          id={spec.id}
          title={spec.title}
          description={spec.description}
          toggleLabel={spec.toggleLabel}
          onOpenTools={setToolsFor}
          botAccess={botAccess.captions.get(spec.id)}
          commandNotice={commandNoticeFor(spec.id)}
          waitingError={spec.waitingError}
          setup={spec.setup}
          footer={spec.footer}
          whenOn={spec.whenOn}
        />
      ),
    };
  });
  const tileItems: ListItem[] = tiles
    .filter((tile) => (tile.server || !isWebClient()) && matchesFilter(tile, filter) && matchesQuery(tile, query))
    .map((tile) => ({
      key: tile.key,
      added: Boolean(tile.server),
      shown: true,
      node: (
        <ConnectorCard
          entry={tile.entry}
          server={tile.server}
          name={tile.name}
          description={tile.description}
          botAccess={tile.server ? botAccess.captions.get(tile.server.id) : undefined}
          commandNotice={tile.server ? commandNoticeFor(tile.server.id) : undefined}
          busy={mcp.busyId === tile.key || (tile.server ? mcp.busyId === tile.server.id : false)}
          t={t}
          onAdd={() => { void mcp.addFromCatalog(tile.entry); }}
          onConnect={() => { if (tile.server) void mcp.connect(tile.server.id); }}
          onDisconnect={() => { if (tile.server) void mcp.disconnect(tile.server.id); }}
          onEdit={() => { if (tile.server) mcp.openEdit(tile.server); }}
          onRemove={() => setConfirmDelete(tile.server ?? null)}
          onOpenTools={() => setToolsFor(tile.server?.id ?? null)}
        />
      ),
    }));

  const { added, rest } = addedFirst([...builtinItems, ...tileItems], (item) => item.added);
  const addedShown = added.some((item) => item.shown);
  const restShown = rest.some((item) => item.shown);
  const withHeaders = addedShown && restShown;
  const row = (item: ListItem, wide: boolean): React.ReactNode => (
    <Box key={item.key} display={item.shown ? 'block' : 'none'} style={wide ? FULL_ROW : undefined}>{item.node}</Box>
  );
  const header = (key: string, label: string): React.ReactNode => (
    <Box key={key} style={FULL_ROW}><GroupHeader label={label} mb={0} /></Box>
  );
  const listChildren = [
    ...(withHeaders ? [header('header-added', t('settings.mcp.group.added'))] : []),
    ...added.map((item) => row(item, true)),
    ...(withHeaders ? [header('header-more', t('settings.mcp.group.more'))] : []),
    ...rest.map((item) => row(item, false)),
  ];

  return (
    <Box>
      {}
      <SectionCard style={{ marginBottom: sectionGap }}>
        <SectionNote above mb={botAccess.summary ? 6 : 12}>{t('settings.mcp.hint')}</SectionNote>
        <SectionTools>
          {botAccess.summary && <Box mb={12}><BotAccessCaption text={botAccess.summary} /></Box>}

          <Group gap={8} wrap="nowrap" mb={10}>
            <AppTextInput
              flex={1}
              size="sm"
              placeholder={t('settings.mcp.search')}
              aria-label={t('settings.mcp.search')}
              leftSection={<Search size={14} />}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <AtComputer as="nothing">
              <AppButton variant="default" size="sm" leftSection={<Plus size={14} />} onClick={mcp.openAdd}>
                {t('settings.mcp.addCustom')}
              </AppButton>
            </AtComputer>
          </Group>

          {}
          <Chip.Group value={filter} onChange={(next) => setFilter(typeof next === 'string' ? next : 'all')}>
            <Group gap={4} wrap="wrap" mb={14} data-filters="">
              <Chip value="all" size="xs" variant="light" styles={FILTER_CHIP_STYLES}>{t('settings.mcp.filter.all')}</Chip>
              <Chip value="connected" size="xs" variant="light" styles={FILTER_CHIP_STYLES}>
                {`${t('settings.mcp.filter.connected')}${connectedCount > 0 ? ` (${connectedCount})` : ''}`}
              </Chip>
              <Chip value="open" size="xs" variant="light" styles={FILTER_CHIP_STYLES}>{t('settings.mcp.filter.open')}</Chip>
              {MCP_CATEGORIES.map((category) => (
                <Chip key={category} value={category} size="xs" variant="light" styles={FILTER_CHIP_STYLES}>
                  {t(`settings.mcp.category.${category}`)}
                </Chip>
              ))}
            </Group>
          </Chip.Group>
        </SectionTools>

        {mcp.error && !mcp.form && (
          <Text fz="var(--font-size-sm)" c="var(--error-text)" mb={10}>{mcp.error}</Text>
        )}

        {}
        <SimpleGrid type="container" cols={{ base: 1, [TWO_TILES_FROM]: 2 }} spacing={10} verticalSpacing={10} data-setting="list">
          {listChildren}
        </SimpleGrid>
        {!addedShown && !restShown && (
          <Text fz="var(--font-size-sm)" c="dimmed">{t('settings.mcp.empty')}</Text>
        )}
      </SectionCard>

      <ConnectorFormModal mcp={mcp} t={t} />
      <ConnectorToolsModal server={toolsServer} onClose={() => setToolsFor(null)} t={t} />

      <WebDialog
        open={confirmDelete !== null}
        title={fillTemplate(t('settings.mcp.delete.confirm.title'), { name: confirmDelete?.name ?? '' })}
        description={t('settings.mcp.delete.confirm.detail')}
        confirmText={t('settings.mcp.delete')}
        cancelText={t('dialog.cancel')}
        danger
        onConfirm={() => {
          const server = confirmDelete;
          setConfirmDelete(null);
          if (server) void mcp.removeServer(server.id);
        }}
        onCancel={() => setConfirmDelete(null)}
      />
    </Box>
  );
};
