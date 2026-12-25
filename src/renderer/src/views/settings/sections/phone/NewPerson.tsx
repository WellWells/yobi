import React, { useState } from 'react';
import { Group, Stack } from '@mantine/core';
import { PERSON_NAME_MAX } from '../../../../../../shared/people';
import type { PersonPatch } from '../../../../../../shared/people';
import { isByokTargetUrl } from '../../../../../../shared/types';
import { AppButton } from '../../../../components/AppButton';
import { visibleModels } from '../../../../config/models';
import { selectHiddenSources, useAppStore } from '../../../../store/appStore';
import { AppTextInput } from '../../components';
import { InnerBox } from './parts';
import { PersonAccess } from './PersonAccess';

interface Props {
  busy: boolean;
  onAdd: (person: PersonPatch) => void;
  onCancel: () => void;
  name?: string;
  addLabel?: string;
  t: (key: string) => string;
}

export const NewPerson: React.FC<Props> = ({ busy, onAdd, onCancel, name: called = '', addLabel, t }) => {
  const [person, setPerson] = useState<{ name: string; models: string[]; connectors: string[] }>(() => {
    const app = useAppStore.getState();
    const models = visibleModels(app, selectHiddenSources(app)).map(({ url }) => url).filter(isByokTargetUrl);
    return { name: called, models, connectors: [] };
  });
  const change = (patch: PersonPatch): void => setPerson((now) => ({ ...now, ...patch }));
  const name = person.name.trim();

  return (
    <InnerBox>
      <Stack gap={16}>
        <AppTextInput
          autoFocus
          label={t('settings.people.name')}
          placeholder={t('settings.people.name.placeholder')}
          value={person.name}
          maxLength={PERSON_NAME_MAX}
          maw={320}
          onChange={(event) => change({ name: event.currentTarget.value })}
        />
        <PersonAccess models={person.models} connectors={person.connectors} onChange={change} t={t} />
        <Group gap={8}>
          <AppButton variant="default" loading={busy} disabled={!name} onClick={() => onAdd({ ...person, name })}>{addLabel ?? t('settings.people.addAndConnect')}</AppButton>
          <AppButton variant="default" onClick={onCancel}>{t('dialog.cancel')}</AppButton>
        </Group>
      </Stack>
    </InnerBox>
  );
};
