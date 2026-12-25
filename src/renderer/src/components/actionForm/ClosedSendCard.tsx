import { useEffect, useRef } from 'react';
import { Box, Stack, Text } from '@mantine/core';
import { Copy } from 'lucide-react';
import { useCopyFeedback } from '../../hooks/useCopyFeedback';
import { useAgentConfirmStore } from '../../store/agentConfirmStore';
import type { ClosedSend } from '../../store/agentConfirmStore';
import { useI18nStore } from '../../store/i18nStore';
import { AppButton } from '../AppButton';
import { StatusLine } from '../StatusLine';
import styles from './actionForm.module.css';
import { copyText } from './formText';

export function ClosedSendCard({ closed }: { closed: ClosedSend }) {
  const t = useI18nStore((s) => s.t);
  const locale = useI18nStore((s) => s.locale);
  const putAway = useAgentConfirmStore((s) => s.putAway);
  const { copied, copy } = useCopyFeedback();
  const root = useRef<HTMLDivElement>(null);
  const { form, edits, typed } = closed.draft;
  const text = copyText(form, edits, typed, t, locale);

  useEffect(() => {
    if (document.activeElement === document.body) root.current?.focus({ preventScroll: true });
  }, []);

  return (
    <Box ref={root} tabIndex={-1} data-autofocus className={styles.form}>
      <Stack gap={12}>
        <StatusLine tone="warning">{t(`agent.confirm.form.closed.${closed.how}`)}</StatusLine>
        <Box className={styles.sheet} px={12} py={4} mah="16rem" style={{ overflowY: 'auto' }}>
          <Text className={styles.plain}>{text}</Text>
        </Box>
        <Box className={styles.buttons}>
          <AppButton variant="default" onClick={() => putAway(closed.id)}>{t('agent.confirm.form.closed.close')}</AppButton>
          <AppButton leftSection={<Copy size={14} />} onClick={() => { void copy(text); }}>{copied ? t('common.copied') : t('common.copy')}</AppButton>
        </Box>
      </Stack>
    </Box>
  );
}
