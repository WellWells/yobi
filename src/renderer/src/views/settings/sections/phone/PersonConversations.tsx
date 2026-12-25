import React, { useEffect, useState } from 'react';
import { Box, Center, Group, Loader, ScrollArea, Stack, Text, UnstyledButton } from '@mantine/core';
import { ArrowLeft, MessageSquare } from 'lucide-react';
import type { PersonConversation, PersonConversationDoc, PersonDirectoryEntry } from '../../../../../../shared/people';
import { fillTemplate } from '../../../../../../shared/fillTemplate';
import { peopleApi } from '../../../../api/electronApi';
import { AppButton } from '../../../../components/AppButton';
import { AppModal } from '../../../../components/AppModal';
import { openConversationFile } from '../../../../hooks/openConversationFile';
import { useFormatTime } from '../../../../hooks/useFormatTime';
import { showAppNotice } from '../../../../hooks/useUiNotifications';
import { useAppStore } from '../../../../store/appStore';
import { ConversationView } from '../../../chat/ConversationView';
import { Plain } from './parts';

type T = (key: string) => string;

interface Props {
  person: { id: string; name: string } | null;
  onClose: () => void;
  t: T;
}

export const PersonConversations: React.FC<Props> = ({ person, onClose, t }) => (
  <AppModal
    opened={person !== null}
    onClose={onClose}
    size="xl"
    icon={<MessageSquare size={18} />}
    title={fillTemplate(t('settings.people.conversationsOf'), { name: person?.name ?? '' })}
  >
    {person && <Reader key={person.id} personId={person.id} onClose={onClose} t={t} />}
  </AppModal>
);

const Reader: React.FC<{ personId: string; onClose: () => void; t: T }> = ({ personId, onClose, t }) => {
  const formatTime = useFormatTime();
  const [list, setList] = useState<PersonConversation[] | null>(null);
  const [open, setOpen] = useState<PersonConversationDoc | null>(null);
  const [copying, setCopying] = useState(false);

  useEffect(() => {
    let live = true;
    void peopleApi.directory().catch((): PersonDirectoryEntry[] => []).then((people) => {
      if (live) setList(people.find(({ id }) => id === personId)?.conversations ?? []);
    });
    return () => { live = false; };
  }, [personId]);

  const gone = (): void => { showAppNotice({ message: t('web.member.conversationGone'), level: 'warning' }); };
  const read = async (id: string): Promise<void> => {
    const doc = await peopleApi.read(personId, id).catch(() => null);
    if (doc) setOpen(doc);
    else gone();
  };
  const askOn = async (id: string): Promise<void> => {
    setCopying(true);
    const copy = await peopleApi.copy(personId, id).catch(() => null);
    setCopying(false);
    if (!copy) {
      gone();
      return;
    }
    onClose();
    const app = useAppStore.getState();
    app.leaveTempChat();
    app.setView('chat');
    await openConversationFile(copy);
  };

  if (open) {
    return (
      <Stack gap={12}>
        <Group justify="space-between" gap={8}>
          <AppButton variant="default" leftSection={<ArrowLeft size={14} />} onClick={() => setOpen(null)}>{t('settings.people.back')}</AppButton>
          <AppButton variant="default" loading={copying} onClick={() => { void askOn(open.id); }}>{t('settings.people.askOn')}</AppButton>
        </Group>
        <Plain>{t('settings.people.askOn.hint')}</Plain>
        <Box h="60vh" style={{ overflowY: 'auto' }}>
          <ConversationView conversation={open.doc} conversationPath={`${personId}/${open.id}`} readOnly />
        </Box>
      </Stack>
    );
  }
  if (!list) return <Center h={160}><Loader /></Center>;
  if (list.length === 0) return <Plain>{t('settings.people.noConversations')}</Plain>;
  return (
    <ScrollArea.Autosize mah="60vh">
      <Stack gap={2}>
        {list.map(({ id, title, at }) => (
          <UnstyledButton key={id} px={8} py={8} onClick={() => { void read(id); }}>
            <Text fz="var(--font-size-base)" truncate>{title || '...'}</Text>
            <Text fz="var(--font-size-sm)" c="dimmed" style={{ fontVariantNumeric: 'tabular-nums' }}>{formatTime(at)}</Text>
          </UnstyledButton>
        ))}
      </Stack>
    </ScrollArea.Autosize>
  );
};
