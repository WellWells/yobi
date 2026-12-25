import React, { useEffect, useRef, useState } from 'react';
import { Box, Group, Stack, Text } from '@mantine/core';
import { formatCardTime } from '../../../../../../shared/captureCard';
import { fillTemplate } from '../../../../../../shared/fillTemplate';
import { joinWaits } from '../../../../../../shared/yobiApi';
import type { YobiApiSnapshot, YobiJoinAs, YobiJoinView } from '../../../../../../shared/yobiApi';
import { AppButton } from '../../../../components/AppButton';
import { SelectDropdown } from '../../../../components/SelectDropdown';
import { useI18nStore } from '../../../../store/i18nStore';
import { SettingField, StatusLine } from '../../components';
import type { YobiApiSettings } from '../../hooks/useYobiApiSettings';
import { NewPerson } from './NewPerson';
import { InnerBox, Plain } from './parts';

type T = (key: string) => string;

interface Props {
  api: YobiApiSettings;
  settings: YobiApiSnapshot;
  t: T;
}

const NEW = 'new';
const ME = 'me';

export const JoinRequests: React.FC<Props> = ({ api, settings, t }) => {
  const { joins } = settings;
  if (joins.length === 0) return null;
  const waiting = joins.filter(joinWaits);
  return (
    <Stack gap={6} role="group" aria-label={t('settings.people.join.waiting')}>
      <Group justify="space-between" gap={8}>
        <Text fz="var(--font-size-sm)" fw={600} c="var(--mantine-color-default-color)">{t('settings.people.join.waiting')}</Text>
        {waiting.length > 1 && (
          <AppButton variant="subtle" size="compact-sm" onClick={() => { void api.dropJoin(); }}>{t('settings.people.join.ignoreAll')}</AppButton>
        )}
      </Group>
      {joins.map((join) => <JoinRow key={join.id} join={join} api={api} settings={settings} t={t} />)}
    </Stack>
  );
};

const JoinRow: React.FC<Props & { join: YobiJoinView }> = ({ join, api, settings, t }) => {
  const locale = useI18nStore((s) => s.locale);
  const [allowing, setAllowing] = useState(false);
  const { id, name, device, check, via, askedAt } = join;
  const person = settings.people.find((one) => one.id === join.person);
  const waits = joinWaits(join);
  const named = (key: string): string => fillTemplate(t(key), { name });
  const time = formatCardTime(askedAt, locale);

  return (
    <InnerBox>
      <Stack gap={10}>
        <Group justify="space-between" align="flex-start" gap={8}>
          <Box style={{ minWidth: 0, flex: '1 1 200px' }}>
            <Text fz="var(--font-size-sm)" fw={600} c="var(--mantine-color-default-color)" style={{ overflowWrap: 'anywhere' }}>{name}</Text>
            <Plain>{[device, t(`settings.people.join.via.${via}`), time].join(' · ')}</Plain>
          </Box>
          {waits && (
            <Box>
              <Plain>{t('settings.people.join.check')}</Plain>
              <Text fz="var(--font-size-xl)" fw={700} ff="var(--font-mono)" lh={1.3} c="var(--mantine-color-default-color)">{check}</Text>
            </Box>
          )}
        </Group>
        {!waits && (
          <StatusLine tone="success">
            {person ? fillTemplate(t('settings.people.join.allowed'), { name: person.name }) : t('settings.people.join.allowed.me')}
          </StatusLine>
        )}
        {allowing && waits ? (
          <JoinAnswer join={join} api={api} settings={settings} onDone={() => setAllowing(false)} t={t} />
        ) : (
          <Group gap={8}>
            {waits && <AppButton variant="default" aria-label={named('settings.people.join.allowNamed')} onClick={() => setAllowing(true)}>{t('settings.people.join.allow')}</AppButton>}
            <AppButton variant="default" aria-label={named(waits ? 'settings.people.join.ignoreNamed' : 'settings.people.join.takeBackNamed')} onClick={() => { void api.dropJoin(id); }}>
              {t(waits ? 'settings.people.join.ignore' : 'settings.people.join.takeBack')}
            </AppButton>
          </Group>
        )}
      </Stack>
    </InnerBox>
  );
};

const JoinAnswer: React.FC<Props & { join: YobiJoinView; onDone: () => void }> = ({ join, api, settings, onDone, t }) => {
  const [as, setAs] = useState(NEW);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => top.current?.focus({ preventScroll: true }), []);
  const { people } = settings;
  const mine = as === ME;
  const existing = people.find(({ id }) => id === as);

  const allow = async (whom: YobiJoinAs): Promise<void> => {
    setBusy(true);
    try {
      if (await api.allowJoin(join.id, whom)) onDone();
      else setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap={12} ref={top} tabIndex={-1} style={{ outline: 'none' }}>
      <Plain strong>{fillTemplate(t(mine ? 'settings.people.join.checkFirst.me' : 'settings.people.join.checkFirst'), { code: join.check })}</Plain>
      {join.via === 'lan' && <StatusLine tone="warning">{t('settings.people.join.lan')}</StatusLine>}
      {join.via === 'loopback' && <StatusLine tone="warning">{t('settings.people.join.proxy')}</StatusLine>}
      <SettingField label={t('settings.people.join.as')}>
        <Box maw={320}>
          <SelectDropdown
            aria-label={t('settings.people.join.as')}
            value={mine || existing ? as : NEW}
            options={[
              { value: NEW, label: t('settings.people.join.as.new') },
              { value: ME, label: t('settings.people.join.as.me') },
              ...people.map(({ id, name }) => ({ value: id, label: name })),
            ]}
            onChange={setAs}
            disabled={busy}
          />
        </Box>
      </SettingField>
      {failed && <StatusLine tone="error">{t('settings.people.join.failed')}</StatusLine>}
      {mine || existing ? (
        <>
          <StatusLine tone="warning">
            {existing ? fillTemplate(t('settings.people.join.as.existing'), { name: existing.name }) : t('settings.people.join.as.me.sees')}
          </StatusLine>
          <Group gap={8}>
            <AppButton variant="default" loading={busy} onClick={() => { void allow(existing ? { person: existing.id } : { me: true }); }}>{t('settings.people.join.confirm')}</AppButton>
            <AppButton variant="default" onClick={onDone}>{t('dialog.cancel')}</AppButton>
          </Group>
        </>
      ) : (
        <NewPerson
          busy={busy}
          name={join.name}
          addLabel={t('settings.people.join.confirm')}
          onAdd={(person) => { void allow({ add: person }); }}
          onCancel={onDone}
          t={t}
        />
      )}
    </Stack>
  );
};
