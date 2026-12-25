import React, { useEffect, useState } from 'react';
import { Center, List, Loader, Stack } from '@mantine/core';
import type { WebIconToken } from '../../../../../../shared/webApp';
import { isAndroidWebClient } from '../../../../utils/webClient';
import { post } from '../../../../web/webApi';
import { noteFailure, showIconToken } from '../../../../web/webSession';
import { Plain } from './parts';

const IOS_STEPS = ['web.home.ios.share', 'web.home.ios.add', 'web.home.ios.app'] as const;
const ANDROID_STEPS = ['web.home.android.menu', 'web.home.android.add'] as const;

export const HomeScreenSteps: React.FC<{ t: (key: string) => string }> = ({ t }) => {
  const [ready, setReady] = useState<'yes' | 'no' | null>(null);
  useEffect(() => {
    let open = true;
    post<WebIconToken>('icon').then(({ token }) => {
      if (!open) return;
      showIconToken(token);
      setReady('yes');
    }, (err: unknown) => {
      noteFailure(err);
      if (open) setReady('no');
    });
    return () => { open = false; showIconToken(null); };
  }, []);

  if (ready === null) return <Center py={32}><Loader aria-label={t('common.loading')} /></Center>;
  return (
    <Stack gap={14}>
      <List type="ordered" spacing={10} fz="var(--font-size-md)">
        {(isAndroidWebClient() ? ANDROID_STEPS : IOS_STEPS).map((step) => <List.Item key={step}>{t(step)}</List.Item>)}
      </List>
      <Plain>{t(ready === 'yes' ? 'web.home.note' : 'web.home.noteCode')}</Plain>
    </Stack>
  );
};
