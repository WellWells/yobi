import React, { useEffect, useRef, useState } from 'react';
import { Box, Group, UnstyledButton } from '@mantine/core';
import { ListOrdered } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { useAppStore } from '../../store/appStore';
import { useI18nStore } from '../../store/i18nStore';
import { BottomSheet } from '../BottomSheet';
import styles from '../TitleBar.module.css';
import { QueueItems } from './QueuePopover';
import { useQueueActions } from './useQueueActions';

export const QueuePill = React.forwardRef<HTMLDivElement>((_props, ref) => {
  const t = useI18nStore((s) => s.t);
  const { processing, total, current } = useAppStore(useShallow((s) => ({
    processing: s.status === 'processing', total: s.queue.total, current: s.queue.current,
  })));
  return (
    <Group ref={ref} gap={6} px={12} h={30} wrap="nowrap" className={styles.statusBadge} data-tone={processing ? 'processing' : 'queued'}>
      <Box component="span" w={7} h={7} display="inline-block" className={styles.statusDot} />
      <ListOrdered size={12} />
      {processing
        ? fillTemplate(t('status.processing'), { count: String(total) })
        : fillTemplate(t('status.queuePending'), { count: String(Math.max(total - current, 0)) })}
    </Group>
  );
});
QueuePill.displayName = 'QueuePill';

export const QueueSheetButton: React.FC = () => {
  const t = useI18nStore((s) => s.t);
  const items = useAppStore((s) => s.queue.items);
  const busy = useAppStore((s) => s.queue.total > 0);
  const actions = useQueueActions();
  const [open, setOpen] = useState(false);
  useEffect(() => { if (!busy) setOpen(false); }, [busy]);
  const last = useRef(items);
  if (busy) last.current = items;
  return (
    <>
      {busy && (
        <UnstyledButton aria-haspopup="dialog" onClick={() => setOpen(true)} style={{ flexShrink: 0 }}>
          <QueuePill />
        </UnstyledButton>
      )}
      <BottomSheet opened={open && busy} onClose={() => setOpen(false)} title={t('queue.panel.title')}>
        <QueueItems {...actions} items={last.current} t={t} />
      </BottomSheet>
    </>
  );
};
