import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Box, Flex } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useShallow } from 'zustand/react/shallow';
import { drawnView, isMainView, useAppStore } from '../store/appStore';
import { useI18nStore } from '../store/i18nStore';
import { AppWindow } from 'lucide-react';
import { agentApi, flowApi, systemApi } from '../api/electronApi';
import { useAgentRunStore } from '../store/useAgentRunStore';
import { useHandheld } from '../hooks/useHandheld';
import { useFlowBuildStore } from '../store/useFlowBuildStore';
import { isMac } from '../utils/keyLabels';
import { isWebClient } from '../utils/webClient';
import { CAPTION_ROW, statusWrapperStyle } from './titlebar/constants';
import { MacWindowControls, WindowsControls } from './titlebar/WindowControls';
import { QueuePill } from './titlebar/QueuePill';
import { QueuePopover } from './titlebar/QueuePopover';
import { useQueueActions } from './titlebar/useQueueActions';
import { TOP_ROW_HEIGHT, ToolbarIconButton } from './PanelToolbar';
import { AppButton } from './AppButton';
import { useCaptionStore } from '../store/captionStore';
import styles from './TitleBar.module.css';
import { useSystemTextScale } from '../styles/systemTextScale';

export const WORKER_LABEL_MIN_WINDOW = 1_050;

function usePublishedWidth(ref: React.RefObject<HTMLElement | null>, variable: string): void {
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const root = document.documentElement;
    const write = (): void => root.style.setProperty(variable, `${Math.ceil(element.getBoundingClientRect().width)}px`);
    write();
    const observer = new ResizeObserver(write);
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.style.removeProperty(variable);
    };
  }, [ref, variable]);
}

export const TitleBar: React.FC = () => {
  const { queue, currentView, overBackdrop } = useAppStore(
    useShallow((s) => ({
      queue: s.queue,
      currentView: drawnView(s),
      overBackdrop: !isMainView(s.currentView),
    })),
  );
  const t = useI18nStore((s) => s.t);
  const web = isWebClient();
  const textScale = useSystemTextScale();
  const wideWindow = useMediaQuery(`(min-width: ${WORKER_LABEL_MIN_WINDOW * textScale}px)`, true, { getInitialValueInEffect: false });
  const narrowPane = useCaptionStore((s) => s.narrowIn.includes(currentView));
  const workerLabelled = wideWindow && !narrowPane;
  const handheld = useHandheld();

  useEffect(() => agentApi.onTrace((payload) => useAgentRunStore.getState().applyTrace(payload)), []);
  useEffect(() => flowApi.onBuildProgress((payload) => useFlowBuildStore.getState().applyBuild(payload)), []);
  const queueActions = useQueueActions();
  const [queuePopoverOpen, setQueuePopoverOpen] = useState(false);
  const [popoverPos, setPopoverPos] = useState<{ top: number; right: number }>({ top: 52, right: 6 });
  const queuePopoverCloseTimerRef = useRef<number | null>(null);
  const statusBadgeRef = useRef<HTMLDivElement>(null);
  const clusterRef = useRef<HTMLDivElement>(null);
  const trafficLightsRef = useRef<HTMLDivElement>(null);
  usePublishedWidth(clusterRef, '--caption-right');
  usePublishedWidth(trafficLightsRef, '--caption-left');

  const [windowFocused, setWindowFocused] = useState(() => document.hasFocus());
  useEffect(() => {
    const onFocus = (): void => setWindowFocused(true);
    const onBlur = (): void => setWindowFocused(false);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useEffect(() => () => {
    if (queuePopoverCloseTimerRef.current) {
      window.clearTimeout(queuePopoverCloseTimerRef.current);
    }
  }, []);

  const hasQueueItems = queue.total > 0 && !handheld;

  useEffect(() => {
    if (!hasQueueItems) {
      setQueuePopoverOpen(false);
    }
  }, [hasQueueItems]);

  const openQueuePopover = (): void => {
    if (!hasQueueItems) return;
    if (queuePopoverCloseTimerRef.current) {
      window.clearTimeout(queuePopoverCloseTimerRef.current);
      queuePopoverCloseTimerRef.current = null;
    }
    if (statusBadgeRef.current) {
      const rect = statusBadgeRef.current.getBoundingClientRect();
      setPopoverPos({ top: rect.bottom + 4, right: window.innerWidth - rect.right });
    }
    setQueuePopoverOpen(true);
  };

  const closeQueuePopoverSoon = (): void => {
    if (queuePopoverCloseTimerRef.current) {
      window.clearTimeout(queuePopoverCloseTimerRef.current);
    }
    queuePopoverCloseTimerRef.current = window.setTimeout(() => {
      setQueuePopoverOpen(false);
      queuePopoverCloseTimerRef.current = null;
    }, 140);
  };

  return (
    <>
      {isMac && !web && (
        <Flex ref={trafficLightsRef} {...CAPTION_ROW} h={TOP_ROW_HEIGHT} align="center" className={`${styles.caption} ${styles.trafficLights}`}>
          <MacWindowControls t={t} focused={windowFocused} />
        </Flex>
      )}
      {}
      <Flex ref={clusterRef} {...CAPTION_ROW} h={TOP_ROW_HEIGHT} pr={web ? (hasQueueItems ? 10 : 0) : isMac ? 10 : 0} align="center" gap={6} className={`${styles.caption} ${styles.cluster}`} data-over-backdrop={overBackdrop || undefined}>
        {}
        {hasQueueItems && (
          <Box
            pos="relative"
            style={statusWrapperStyle}
            onMouseEnter={openQueuePopover}
            onMouseLeave={closeQueuePopoverSoon}
          >
            <QueuePill ref={statusBadgeRef} />

            {queuePopoverOpen && (
              <QueuePopover
                pos={popoverPos}
                {...queueActions}
                items={queue.items}
                onMouseEnter={openQueuePopover}
                onMouseLeave={closeQueuePopoverSoon}
                t={t}
              />
            )}
          </Box>
        )}

        {}
        {!web && (workerLabelled ? (
          <AppButton
            variant="subtle"
            size="xs"
            h={30}
            px={10}
            radius="sm"
            leftSection={<AppWindow size={15} />}
            onClick={() => systemApi.showWorker()}
          >
            {t('titlebar.worker.open')}
          </AppButton>
        ) : (
          <ToolbarIconButton icon={AppWindow} label={t('titlebar.worker.open')} onClick={() => systemApi.showWorker()} />
        ))}

        {!isMac && !web && <WindowsControls t={t} focused={windowFocused} />}
      </Flex>
    </>
  );
};
