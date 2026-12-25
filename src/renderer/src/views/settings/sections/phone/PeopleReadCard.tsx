import React, { useEffect, useState } from 'react';
import { Stack } from '@mantine/core';
import { Users } from 'lucide-react';
import type { PersonDirectoryEntry } from '../../../../../../shared/people';
import { fillTemplate } from '../../../../../../shared/fillTemplate';
import { peopleApi } from '../../../../api/electronApi';
import { AppButton } from '../../../../components/AppButton';
import { SectionCard, SectionNote, SectionTitle, SettingRow } from '../../components';
import { usePageOnScreen } from '../../FreezeWhileHidden';
import { PersonConversations } from './PersonConversations';

export const PeopleReadCard: React.FC<{ sectionGap: number; t: (key: string) => string }> = ({ sectionGap, t }) => {
  const onScreen = usePageOnScreen();
  const [people, setPeople] = useState<PersonDirectoryEntry[]>([]);
  const [reading, setReading] = useState<PersonDirectoryEntry | null>(null);

  useEffect(() => {
    if (!onScreen) return;
    void peopleApi.directory().then(setPeople, () => undefined);
  }, [onScreen]);

  if (people.length === 0) return null;
  return (
    <SectionCard style={{ marginBottom: sectionGap }}>
      <SectionTitle icon={<Users size={15} />} label={t('settings.people.title')} />
      <SectionNote>{t('settings.people.readLead')}</SectionNote>
      <Stack gap={8}>
        {people.map((person) => (
          <SettingRow
            key={person.id}
            label={person.name}
            control={(
              <AppButton
                variant="default"
                aria-label={fillTemplate(t('settings.people.conversationsOf'), { name: person.name })}
                onClick={() => setReading(person)}
              >
                {t('settings.people.conversations')}
              </AppButton>
            )}
          />
        ))}
      </Stack>
      <PersonConversations person={reading} onClose={() => setReading(null)} t={t} />
    </SectionCard>
  );
};
