import React, { useState } from 'react';
import { Group } from '@mantine/core';
import { LogOut, Mic, MonitorSmartphone, SquarePlus } from 'lucide-react';
import { AppButton } from '../../../../components/AppButton';
import { AppModal } from '../../../../components/AppModal';
import { WebDialog } from '../../../../components/WebDialog';
import { SectionCard, SectionNote, SectionTitle } from '../../components';
import { fillTemplate } from '../../../../../../shared/fillTemplate';
import { isOffered } from '../../../../../../shared/untried';
import { joinSentences } from '../../../../utils/joinSentences';
import { isAndroidWebClient, isAppleWebClient, isInstalledWebClient, isIosWebClient } from '../../../../utils/webClient';
import { signOut, useWebSession } from '../../../../web/webSession';
import { HomeScreenSteps } from './HomeScreenSteps';
import { SiriSteps } from './SiriSteps';

export const ThisDeviceCard: React.FC<{ sectionGap: number; t: (key: string) => string }> = ({ sectionGap, t }) => {
  const session = useWebSession((s) => s.session);
  const [open, setOpen] = useState<'home' | 'siri' | 'leave' | null>(null);
  const close = (): void => setOpen(null);
  const addable = !isInstalledWebClient() && (isIosWebClient() || isAndroidWebClient());

  return (
    <>
      <SectionCard style={{ marginBottom: sectionGap }}>
        <SectionTitle icon={<MonitorSmartphone size={15} />} label={t('web.device.title')} />
        <SectionNote>{joinSentences(fillTemplate(t('web.device.lead'), { name: session?.name ?? '' }), t('web.device.others'))}</SectionNote>
        <Group gap={8} data-setting="action">
          {addable && <AppButton variant="default" leftSection={<SquarePlus size={16} />} onClick={() => setOpen('home')}>{t('web.home.title')}</AppButton>}
          {session && isAppleWebClient() && <AppButton variant="default" leftSection={<Mic size={16} />} onClick={() => setOpen('siri')}>{t('web.siri.title')}</AppButton>}
          <AppButton variant="default" data-danger="" leftSection={<LogOut size={16} />} onClick={() => setOpen('leave')}>{t('web.signOut')}</AppButton>
        </Group>
      </SectionCard>

      <AppModal opened={open === 'home'} onClose={close} icon={<SquarePlus size={18} />} title={t('web.home.title')}>
        <HomeScreenSteps t={t} />
      </AppModal>
      <AppModal opened={open === 'siri'} onClose={close} icon={<Mic size={18} />} title={t('web.siri.title')}>
        {session && <SiriSteps shortcut={session.shortcut} share={isOffered('share-menu', window.electronAPI.showsUntried)} t={t} />}
      </AppModal>
      <WebDialog
        open={open === 'leave'}
        title={t('web.signOut.title')}
        description={t('web.signOut.body')}
        confirmText={t('web.signOut')}
        cancelText={t('dialog.cancel')}
        onConfirm={() => { close(); void signOut(); }}
        onCancel={close}
      />
    </>
  );
};
