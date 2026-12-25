import React, { useState } from 'react';
import { Box, Group, Stack, Text } from '@mantine/core';
import { KeyRound, MessageSquare, MonitorSmartphone, Pencil, SlidersHorizontal, Trash, UserPlus, Users } from 'lucide-react';
import { PEOPLE_MAX, PERSON_NAME_MAX } from '../../../../../../shared/people';
import type { Person, PersonPatch } from '../../../../../../shared/people';
import { fillTemplate } from '../../../../../../shared/fillTemplate';
import type { YobiApiSnapshot } from '../../../../../../shared/yobiApi';
import { AppButton } from '../../../../components/AppButton';
import { RenameInput } from '../../../../components/RenameInput';
import { WebDialog } from '../../../../components/WebDialog';
import { SettingDivider, SettingRow, ToggleSwitch } from '../../components';
import type { YobiApiSettings } from '../../hooks/useYobiApiSettings';
import { ConnectPanel } from './ConnectPanel';
import { JoinRequests } from './JoinRequests';
import { LoginSetting } from './LoginSetting';
import { NewPerson } from './NewPerson';
import { CardHeader, InnerBox, Plain, RowButton } from './parts';
import { PersonAccess } from './PersonAccess';
import { PersonConversations } from './PersonConversations';

type T = (key: string) => string;

interface Props {
  api: YobiApiSettings;
  settings: YobiApiSnapshot;
  t: T;
}

export const PeopleCard: React.FC<Props> = ({ api, settings, t }) => {
  const [adding, setAdding] = useState(false);
  const [changing, setChanging] = useState<string | null>(null);
  const [reading, setReading] = useState<Person | null>(null);
  const [removing, setRemoving] = useState<Person | null>(null);
  const { people } = settings;

  const add = async (person: PersonPatch): Promise<void> => {
    const id = await api.savePerson(null, person);
    if (!id) return;
    setAdding(false);
    await api.connect({ person: id });
  };

  return (
    <>
      <CardHeader icon={Users} title={t('settings.people.title')} />
      <Stack gap={12} mt={10}>
        <Plain>{t('settings.people.lead')}</Plain>
        <JoinRequests api={api} settings={settings} t={t} />
        {people.length > 0 && (
          <Stack gap={6}>
            {people.map((person) => (
              <PersonRow
                key={person.id}
                person={person}
                devices={settings.keys.filter((key) => key.person === person.id).length}
                changing={changing === person.id}
                onChanging={() => setChanging((now) => (now === person.id ? null : person.id))}
                onRead={() => setReading(person)}
                onRemove={() => setRemoving(person)}
                api={api}
                settings={settings}
                t={t}
              />
            ))}
          </Stack>
        )}
        {adding
          ? <NewPerson busy={api.busy} onAdd={(person) => { void add(person); }} onCancel={() => setAdding(false)} t={t} />
          : people.length < PEOPLE_MAX && (
            <Box>
              <AppButton variant="default" leftSection={<UserPlus size={14} />} onClick={() => setAdding(true)}>{t('settings.people.add')}</AppButton>
            </Box>
          )}
      </Stack>
      {settings.enabled && (
        <>
          <SettingDivider my={16} />
          <SettingRow
            label={t('settings.people.join')}
            hint={t('settings.people.join.hint')}
            control={(
              <ToggleSwitch
                aria-label={t('settings.people.join')}
                checked={settings.joinRequests}
                onChange={() => { void api.setJoinRequests(!settings.joinRequests); }}
              />
            )}
          />
        </>
      )}

      <PersonConversations person={reading} onClose={() => setReading(null)} t={t} />
      <WebDialog
        open={removing !== null}
        title={fillTemplate(t('settings.people.removeTitle'), { name: removing?.name ?? '' })}
        description={t('settings.people.removeBody')}
        confirmText={t('settings.people.remove')}
        cancelText={t('dialog.cancel')}
        danger
        onConfirm={() => {
          if (removing) void api.removePerson(removing.id);
          setRemoving(null);
        }}
        onCancel={() => setRemoving(null)}
      />
    </>
  );
};

interface RowProps extends Props {
  person: Person;
  devices: number;
  changing: boolean;
  onChanging: () => void;
  onRead: () => void;
  onRemove: () => void;
}

const PersonRow: React.FC<RowProps> = ({ person, devices, changing, onChanging, onRead, onRemove, api, settings, t }) => {
  const [draft, setDraft] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const { id, name } = person;
  const named = (key: string): string => fillTemplate(t(key), { name });
  const save = (patch: PersonPatch): void => { void api.savePerson(id, patch); };
  const commit = (): void => {
    const next = (draft ?? '').trim();
    setDraft(null);
    if (next && next !== name) save({ name: next });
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
              aria-label={named('settings.phoneKeys.renameNamed')}
              value={draft}
              onChange={setDraft}
              ai={null}
              maxLength={PERSON_NAME_MAX}
              onFocus={(event) => event.currentTarget.select()}
              commitOnBlur
              onCommit={commit}
              onCancel={() => setDraft(null)}
              tone="accent"
              size="xs"
              maw={280}
            />
          )}
          <Text fz="var(--font-size-sm)" c="dimmed">
            {devices > 0 ? fillTemplate(t('settings.people.devices'), { count: String(devices) }) : t('settings.people.noDevice')}
          </Text>
        </Box>
        <Group gap={2} wrap="nowrap">
          <RowButton icon={<MonitorSmartphone size={13} />} label={t('settings.phone.connect')} name={named('settings.people.connectNamed')} onClick={() => { void api.connect({ person: id }); }} />
          <RowButton icon={<KeyRound size={13} />} label={t('settings.login')} name={named('settings.people.loginNamed')} onClick={() => setSigningIn((open) => !open)} />
          <RowButton icon={<MessageSquare size={13} />} label={t('settings.people.conversations')} name={named('settings.people.conversationsOf')} onClick={onRead} />
          <RowButton icon={<SlidersHorizontal size={13} />} label={t('settings.people.access')} name={named('settings.people.accessNamed')} onClick={onChanging} />
          <RowButton icon={<Pencil size={13} />} label={t('settings.phoneKeys.rename')} name={named('settings.phoneKeys.renameNamed')} onClick={() => setDraft(name)} />
          <RowButton icon={<Trash size={13} />} label={t('settings.people.remove')} name={named('settings.people.removeNamed')} onClick={onRemove} />
        </Group>
      </Group>
      {api.panel && api.panelPerson === id && (
        <Box mt={8}>
          <ConnectPanel
            result={api.panel}
            settings={settings}
            person={name}
            busy={api.busy}
            onConnect={(request) => { void api.connect({ ...request, person: id }); }}
            onRenew={() => { void api.reconnect(); }}
            onClose={api.closePanel}
            t={t}
          />
        </Box>
      )}
      {signingIn && (
        <Box mt={12} mb={4}>
          <LoginSetting api={api} settings={settings} person={person} t={t} />
        </Box>
      )}
      {changing && (
        <Box mt={12} mb={4}>
          <PersonAccess models={person.models} connectors={person.connectors} onChange={save} t={t} />
        </Box>
      )}
    </InnerBox>
  );
};
