import React from 'react';
import { WebDialog } from '../components/WebDialog';
import { useI18nStore } from '../store/i18nStore';
import { useDraftQuestion } from './webAddress';

export function DraftQuestion(): React.ReactElement {
  const t = useI18nStore((s) => s.t);
  const answer = useDraftQuestion((s) => s.answer);
  return (
    <WebDialog
      open={answer !== null}
      danger
      title={t('web.address.replace.title')}
      description={t('web.address.replace.body')}
      confirmText={t('web.address.replace.confirm')}
      cancelText={t('web.address.replace.keep')}
      onConfirm={() => answer?.(true)}
      onCancel={() => answer?.(false)}
    />
  );
}
