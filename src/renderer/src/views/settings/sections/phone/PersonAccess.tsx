import React, { useId } from 'react';
import { Checkbox, Stack, Text } from '@mantine/core';
import { isByokTargetUrl } from '../../../../../../shared/types';
import type { PersonPatch } from '../../../../../../shared/people';
import { useProviderModels } from '../../../../hooks/useProviderModels';
import { useMcpStore } from '../../../../store/useMcpStore';
import { StatusLine } from '../../components';
import { botConnectorOptions } from '../botPermissionsView';
import { Plain } from './parts';

type T = (key: string) => string;

interface Choice {
  value: string;
  label: string;
}

const Choices: React.FC<{ title: string; hint: string; choices: Choice[]; picked: string[]; onPick: (next: string[]) => void; none: string }> = (
  { title, hint, choices, picked, onPick, none },
) => {
  const id = useId();
  return (
    <Stack gap={6} role="group" aria-labelledby={id}>
      <Text id={id} fz="var(--font-size-sm)" fw={600} c="var(--mantine-color-default-color)">{title}</Text>
      <Plain>{hint}</Plain>
      {choices.length === 0 && <Plain>{none}</Plain>}
      {choices.map(({ value, label }) => (
        <Checkbox
          key={value}
          size="xs"
          label={label}
          checked={picked.includes(value)}
          onChange={(event) => onPick(event.currentTarget.checked ? [...picked, value] : picked.filter((one) => one !== value))}
        />
      ))}
    </Stack>
  );
};

interface Props {
  models: string[];
  connectors: string[];
  onChange: (patch: PersonPatch) => void;
  t: T;
}

export const PersonAccess: React.FC<Props> = ({ models, connectors, onChange, t }) => {
  const { sections } = useProviderModels();
  const servers = useMcpStore((s) => s.servers);
  const offered = sections.flatMap((section) => section.models).map(({ url, label }) => ({ value: url, label }));
  const ordered = [...offered.filter(({ value }) => isByokTargetUrl(value)), ...offered.filter(({ value }) => !isByokTargetUrl(value))];
  const signedIn = models.some((url) => !isByokTargetUrl(url));

  return (
    <Stack gap={16} data-person-access="">
      <Stack gap={6}>
        <Choices
          title={t('settings.people.models')}
          hint={t('settings.people.models.hint')}
          none={t('settings.people.models.none')}
          choices={ordered}
          picked={models}
          onPick={(next) => onChange({ models: next })}
        />
        {signedIn && <StatusLine tone="warning">{t('settings.people.models.site')}</StatusLine>}
      </Stack>
      <Stack gap={6}>
        <Choices
          title={t('settings.people.connectors')}
          hint={t('settings.people.connectors.hint')}
          none={t('settings.people.connectors.none')}
          choices={botConnectorOptions(servers, t).map(({ id, name }) => ({ value: id, label: name }))}
          picked={connectors}
          onPick={(next) => onChange({ connectors: next })}
        />
        {connectors.length > 0 && <StatusLine tone="warning">{t('settings.people.connectors.yours')}</StatusLine>}
      </Stack>
    </Stack>
  );
};
