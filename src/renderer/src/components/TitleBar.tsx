import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Box, Flex, Group } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useShallow } from 'zustand/react/shallow';
import { drawnView, isMainView, useAppStore } from '../store/appStore';
import { useI18nStore } from '../store/i18nStore';
import { AppWindow, ListOrdered } from 'lucide-react';
import { agentApi, flowApi, systemApi } from '../api/electronApi';
import { useAgentRunStore } from '../store/useAgentRunStore';
import { useFlowBuildStore } from '../store/useFlowBuildStore';
import { isMac } from '../utils/keyLabels';
import { CAPTION_ROW, statusWrapperStyle } from './titlebar/constants';
import { MacWindowControls, WindowsControls } from './titlebar/WindowControls';
import { QueuePopover } from './titlebar/QueuePopover';
import { TOP_ROW_HEIGHT, ToolbarIconButton } from './PanelToolbar';
import { AppButton } from './AppButton';
import { useCaptionStore } from '../store/captionStore';
import styles from './TitleBar.module.css';
import { fillTemplate } from '../../../shared/fillTemplate';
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
  const { status, queue, currentView, overBackdrop } = useAppStore(
    useShallow((s) => ({
      status: s.status,
      queue: s.queue,
      currentView: drawnView(s),
      overBackdrop: !isMainView(s.currentView),
    })),
  );
  const t = useI18nStore((s) => s.t);
  const textScale = useSystemTextScale();
  const wideWindow = useMediaQuery(`(min-width: ${WORKER_LABEL_MIN_WINDOW * textScale}px)`, true, { getInitialValueInEffect: false });
  const narrowPane = useCaptionStore((s) => s.narrowIn.includes(currentView));
  const workerLabelled = wideWindow && !narrowPane;
  const agentTraces = useAgentRunStore((state) => state.traces);

  useEffect(() => agentApi.onTrace((payload) => useAgentRunStore.getState().applyTrace(payload)), []);
  useEffect(() => flowApi.onBuildProgress((payload) => useFlowBuildStore.getState().applyBuild(payload)), []);
  const handleCancelAgent = useCallback((runId: string): void => { void agentApi.cancel(runId); }, []);
  const [queuePopoverOpen, setQueuePopoverOpen] = useState(false);
  const [cancelingTaskIds, setCancelingTaskIds] = useState<Record<string, boolean>>({});
  const [isForceSkipping, setIsForceSkipping] = useState(false);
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

  const isProcessing = status === 'processing';
  const hasQueueItems = queue.total > 0;
  const queuePending = Math.max(queue.total - queue.current, 0);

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

  const handleCancelQueueTask = useCallback(async (taskId: string): Promise<void> => {
    setCancelingTaskIds((prev) => ({ ...prev, [taskId]: true }));
    try {
      await window.electronAPI.cancelQueueTask(taskId);
    } finally {
      setCancelingTaskIds((prev) => {
        const next = { ...prev };
        delete next[taskId];
        return next;
      });
    }
  }, []);

  const handleForceSkipActiveTask = useCallback(async (taskId: string): Promise<void> => {
    setIsForceSkipping(true);
    try {
      await window.electronAPI.forceSkipActiveTask(taskId);
    } finally {
      setIsForceSkipping(false);
    }
  }, []);

  const statusLabel = isProcessing
    ? fillTemplate(t('status.processing'), { count: String(queue.total) })
    : fillTemplate(t('status.queuePending'), { count: String(queuePending) });

  return (
    <>
      {isMac && (
        <Flex ref={trafficLightsRef} {...CAPTION_ROW} h={TOP_ROW_HEIGHT} align="center" className={`${styles.caption} ${styles.trafficLights}`}>
          <MacWindowControls t={t} focused={windowFocused} />
        </Flex>
      )}
      {}
      <Flex ref={clusterRef} {...CAPTION_ROW} h={TOP_ROW_HEIGHT} pr={isMac ? 10 : 0} align="center" gap={6} className={`${styles.caption} ${styles.cluster}`} data-over-backdrop={overBackdrop || undefined}>
        {}
        {hasQueueItems && (
          <Box
            pos="relative"
            style={statusWrapperStyle}
            onMouseEnter={openQueuePopover}
            onMouseLeave={closeQueuePopoverSoon}
          >
            <Group
              ref={statusBadgeRef}
              gap={6}
              px={12}
              h={30}
              className={styles.statusBadge}
              data-tone={isProcessing ? 'processing' : 'queued'}
            >
              <Box component="span" w={7} h={7} display="inline-block" className={styles.statusDot} />
              <ListOrdered size={12} />
              {statusLabel}
            </Group>

            {queuePopoverOpen && (
              <QueuePopover
                pos={popoverPos}
                items={queue.items}
                cancelingTaskIds={cancelingTaskIds}
                isForceSkipping={isForceSkipping}
                onCancelTask={handleCancelQueueTask}
                onForceSkip={handleForceSkipActiveTask}
                agentTraces={agentTraces}
                onCancelAgent={handleCancelAgent}
                onMouseEnter={openQueuePopover}
                onMouseLeave={closeQueuePopoverSoon}
                t={t}
              />
            )}
          </Box>
        )}

        {}
        {workerLabelled ? (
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
        )}

        {!isMac && <WindowsControls t={t} focused={windowFocused} />}
      </Flex>
    </>
  );
};
