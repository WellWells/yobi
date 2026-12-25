import React, { useState } from 'react';
import { Box, Group, Stack, Text } from '@mantine/core';
import { KeyRound, ListChecks, Pencil, Trash } from 'lucide-react';
import { AtComputer } from '../../../../components/AtComputer';
import { RenameInput } from '../../../../components/RenameInput';
import { WebDialog } from '../../../../components/WebDialog';
import { useI18nStore } from '../../../../store/i18nStore';
import { formatCardTime } from '../../../../../../shared/captureCard';
import { fillTemplate } from '../../../../../../shared/fillTemplate';
import { shortcutRunnable } from '../../../../../../shared/flowAtComputer';
import type { Person } from '../../../../../../shared/people';
import type { FlowDefinition } from '../../../../../../shared/types';
import type { YobiApiKeyView } from '../../../../../../shared/yobiApi';
import { KeyFlows } from './KeyFlows';
import { CardHeader, InnerBox, Plain, RowButton } from './parts';
import { keyAccessLabel } from './phoneSettingsView';

type T = (key: string) => string;

interface KeyRowProps {
  keyView: YobiApiKeyView;
  person?: string;
  flows: FlowDefinition[];
  onRename: (name: string) => void;
  onGrant: (flowId: string, granted: boolean) => void;
  onRemove: () => void;
  t: T;
}

const KeyRow: React.FC<KeyRowProps> = ({ keyView, person, flows, onRename, onGrant, onRemove, t }) => {
  const locale = useI18nStore((s) => s.locale);
  const [draft, setDraft] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const granted = flows.filter((flow) => keyView.flows?.includes(flow.id) && shortcutRunnable(flow)).length;
  const { name, lastUsedAt } = keyView;
  const used = lastUsedAt
    ? fillTemplate(t('settings.phoneKeys.lastUsed'), { time: formatCardTime(lastUsedAt, locale) })
    : t('settings.phoneKeys.neverUsed');

  const commit = (): void => {
    const next = (draft ?? '').trim();
    setDraft(null);
    if (next && next !== name) onRename(next);
  };

  return (
    <InnerBox p="6px 8px">
      <Group justify="space-between" wrap="nowrap" gap={8}>
        <Box style={{ minWidth: 0, flex: 1 }}>
          {draft === null ? (
            <Text fz="var(--font-size-sm)" fw={600} c="var(--mantine-color-default-color)" style={{ overflowWrap: 'anywhere' }}>{name}</Text>
          ) : (
            <RenameInput
              autoFocus
              aria-label={fillTemplate(t('settings.phoneKeys.renameNamed'), { name })}
              value={draft}
              onChange={setDraft}
              ai={null}
              maxLength={40}
              onFocus={(event) => event.currentTarget.select()}
              commitOnBlur
              onCommit={commit}
              onCancel={() => setDraft(null)}
              tone="accent"
              size="xs"
              maw={280}
            />
          )}
          <Text fz="var(--font-size-sm)" c="dimmed" style={{ overflowWrap: 'anywhere', fontVariantNumeric: 'tabular-nums' }}>
            {[
              keyAccessLabel(keyView, t, person),
              ...(keyView.password ? [t('settings.phoneKeys.password')] : []),
              ...(granted > 0 ? [fillTemplate(t('settings.phoneKeys.flowsCount'), { count: String(granted) })] : []),
              used,
            ].join(' · ')}
          </Text>
        </Box>
        <Group gap={2} wrap="nowrap">
          {keyView.access !== 'member' && (
            <AtComputer as="nothing">
              <RowButton icon={<ListChecks size={13} />} label={t('settings.phoneKeys.flows')} name={fillTemplate(t('settings.phoneKeys.flowsNamed'), { name })} onClick={() => setChoosing((open) => !open)} />
            </AtComputer>
          )}
          <RowButton icon={<Pencil size={13} />} label={t('settings.phoneKeys.rename')} name={fillTemplate(t('settings.phoneKeys.renameNamed'), { name })} onClick={() => setDraft(name)} />
          <RowButton icon={<Trash size={13} />} label={t('common.delete')} name={fillTemplate(t('settings.phoneKeys.removeNamed'), { name })} onClick={onRemove} />
        </Group>
      </Group>
      {choosing && <KeyFlows keyView={keyView} flows={flows} onChange={onGrant} t={t} />}
    </InnerBox>
  );
};

interface Props {
  keys: YobiApiKeyView[];
  people: readonly Person[];
  flows: FlowDefinition[];
  onRename: (id: string, name: string) => void;
  onGrant: (id: string, flowId: string, granted: boolean) => void;
  onRemove: (id: string) => void;
  t: T;
}

export const KeyList: React.FC<Props> = ({ keys, people, flows, onRename, onGrant, onRemove, t }) => {
  const [removing, setRemoving] = useState<YobiApiKeyView | null>(null);
  const askPhones = keys.some(({ kind, access }) => kind === 'phone' && access === 'ask');

  return (
    <>
      <CardHeader icon={KeyRound} title={t('settings.phoneKeys.title')} />
      <Stack gap={6} mt={12}>
        {keys.length === 0 && <Plain>{t('settings.phoneKeys.empty')}</Plain>}
        {keys.map((keyView) => (
          <KeyRow
            key={keyView.id}
            keyView={keyView}
            person={people.find(({ id }) => id === keyView.person)?.name}
            flows={flows}
            onRename={(name) => onRename(keyView.id, name)}
            onGrant={(flowId, granted) => onGrant(keyView.id, flowId, granted)}
            onRemove={() => setRemoving(keyView)}
            t={t}
          />
        ))}
        {askPhones && <Plain>{t('settings.phoneKeys.ask.more')}</Plain>}
      </Stack>

      <WebDialog
        open={removing !== null}
        title={fillTemplate(t('settings.phoneKeys.removeTitle'), { name: removing?.name ?? '' })}
        description={t(removing?.kind === 'program' ? 'settings.phoneKeys.removeProgram' : 'settings.phoneKeys.removePhone')}
        confirmText={t('common.delete')}
        cancelText={t('dialog.cancel')}
        danger
        onConfirm={() => {
          if (removing) onRemove(removing.id);
          setRemoving(null);
        }}
        onCancel={() => setRemoving(null)}
      />
    </>
  );
};
