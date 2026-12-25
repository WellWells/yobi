import React from 'react';
import { Link2 } from 'lucide-react';
import { useI18nStore } from '../../store/i18nStore';
import { ComposerNotice } from './ComposerNotice';

export function LinkedTextNotice(): React.ReactElement {
  const t = useI18nStore((s) => s.t);
  return <ComposerNotice icon={<Link2 size={14} />} message={t('input.fromLink')} />;
}
