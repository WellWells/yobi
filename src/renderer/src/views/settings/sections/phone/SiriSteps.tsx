import React from 'react';
import { List, Stack, Text } from '@mantine/core';
import { AppTextInput } from '../../../../components/AppTextInput';
import { fillTemplate } from '../../../../../../shared/fillTemplate';
import { CopyButton, InnerBox, Plain } from './parts';

type T = (key: string) => string;

const QUICK_STEPS = ['quick1', 'quick2', 'quick3'] as const;
const STEPS = ['step1', 'step2', 'step3', 'step4', 'step5'] as const;
const SHARE_STEPS = ['share1', 'share2', 'share3', 'step4', 'share4'] as const;

const Way: React.FC<{ title: string; note?: string; steps: readonly string[]; children: React.ReactNode; t: T }> = ({ title, note, steps, children, t }) => (
  <InnerBox>
    <Stack gap={12} align="flex-start">
      <Text fz="var(--font-size-md)" fw={600} c="var(--mantine-color-default-color)">{title}</Text>
      {children}
      <List type="ordered" spacing={8} fz="var(--font-size-md)">
        {steps.map((step) => <List.Item key={step}>{t(`web.siri.${step}`)}</List.Item>)}
      </List>
      {note && <Plain>{note}</Plain>}
    </Stack>
  </InnerBox>
);

export const SiriSteps: React.FC<{ shortcut: string; share: boolean; t: T }> = ({ shortcut, share, t }) => {
  const url = new URL(shortcut, location.href.replace(/#.*/, '')).href;
  return (
    <Stack gap={14}>
      <Plain strong>{t('web.siri.intro')}</Plain>
      <Way title={t('web.siri.quick')} note={t('web.siri.quickNeeds')} steps={QUICK_STEPS} t={t}>
        <CopyButton primary label={t('web.siri.copyDescription')} text={fillTemplate(t('web.siri.description'), { url })} />
      </Way>
      <Way title={t('web.siri.steps')} steps={STEPS} t={t}>
        <AppTextInput readOnly label={t('web.siri.url')} value={url} w="100%" />
        <CopyButton label={t('web.siri.copy')} text={url} />
      </Way>
      {share && (
        <>
          <Plain strong>{t('web.siri.shareIntro')}</Plain>
          <Way title={t('web.siri.share')} note={t('web.siri.shareNote')} steps={SHARE_STEPS} t={t}>
            <Plain strong>{t('web.siri.shareWays')}</Plain>
            <CopyButton label={t('web.siri.copyDescription')} text={fillTemplate(t('web.siri.shareDescription'), { url })} />
          </Way>
        </>
      )}
    </Stack>
  );
};
