import { Box, Portal } from '@mantine/core';
import { Notifications } from '@mantine/notifications';
import { useI18nStore } from '../store/i18nStore';

export function NoticeRegion() {
  const t = useI18nStore((s) => s.t);
  return (
    <Portal>
      <Box role="region" aria-label={t('notify.region')}>
        <Notifications position="top-right" withinPortal={false} />
      </Box>
    </Portal>
  );
}
