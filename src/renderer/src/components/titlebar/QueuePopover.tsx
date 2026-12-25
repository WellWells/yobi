import React from 'react';
import { Box, Button as MButton, Text } from '@mantine/core';
import { ListChecks, LoaderCircle, SkipForward, X } from 'lucide-react';
import type { QueueTaskItem } from '../../../../shared/types';
import type { AgentTraceTurn } from '../../store/useAgentRunStore';
import { AgentTraceRows } from '../AgentTraceRows';
import styles from '../TitleBar.module.css';

export interface QueueItemsProps {
  items: QueueTaskItem[];
  cancelingTaskIds: Record<string, boolean>;
  isForceSkipping: boolean;
  onCancelTask: (taskId: string) => Promise<void>;
  onForceSkip: (taskId: string) => Promise<void>;
  agentTraces: Record<string, AgentTraceTurn[]>;
  onCancelAgent: (runId: string) => void;
  t: (k: string) => string;
}

export interface QueuePopoverProps extends QueueItemsProps {
  pos: { top: number; right: number };
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}

export const QueuePopover: React.FC<QueuePopoverProps> = ({ pos, onMouseEnter, onMouseLeave, ...queue }) => (
  <Box
    className={styles.popover}
    style={{ top: pos.top, '--pill-right': `${pos.right}px` } as React.CSSProperties}
    onMouseEnter={onMouseEnter}
    onMouseLeave={onMouseLeave}
    onMouseDown={(event) => event.stopPropagation()}
  >
    <Box className={styles.popoverHeader}>
      <ListChecks size={16} style={{ flexShrink: 0 }} />
      <Text component="span">
        {queue.t('queue.panel.title')}
      </Text>
    </Box>
    <Box className={styles.popoverBody}>
      <QueueItems {...queue} />
    </Box>
  </Box>
);

export const QueueItems: React.FC<QueueItemsProps> = ({
  items, cancelingTaskIds, isForceSkipping, onCancelTask, onForceSkip, agentTraces, onCancelAgent, t,
}) => (
  <>
    {items.map((item) => {
      const isRunningItem = item.status === 'running';
      const isCanceling = Boolean(cancelingTaskIds[item.id]);
      const trail = item.agentRunId ? agentTraces[item.agentRunId] : undefined;
      return (
        <Box key={`${item.status}-${item.id}`} className={styles.queueItem} style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
          <Box style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <Box className={styles.queueItemTitleWrapper}>
              <Text className={styles.queueItemTitle}>{item.promptSummary}</Text>
              {isRunningItem && item.progress && (
                <Text className={styles.queueItemProgress}>{item.progress}</Text>
              )}
            </Box>
            <Box className={styles.queueItemRight}>
              <Box className={`${styles.queueItemStatusBadge} ${isRunningItem ? styles.running : styles.queued}`}>
                {isRunningItem ? t('queue.item.running') : t('queue.item.queued')}
              </Box>
              {isRunningItem && item.agentRunId ? (
                <MButton
                  onClick={() => onCancelAgent(item.agentRunId as string)}
                  variant="light"
                  size="xs"
                  color="red"
                  leftSection={<X size={12} />}
                  styles={{ root: { height: 22, fontSize: 'var(--font-size-xs)', fontWeight: 600, padding: '0 8px' } }}
                >
                  {t('queue.cancel')}
                </MButton>
              ) : isRunningItem && item.stopBy === 'skip' ? (
                <MButton
                  onClick={() => { void onForceSkip(item.id); }}
                  disabled={isForceSkipping}
                  variant="light"
                  size="xs"
                  color="var(--mantine-color-warning)"
                  leftSection={isForceSkipping ? <LoaderCircle size={12} /> : <SkipForward size={12} />}
                  styles={{ root: { height: 22, fontSize: 'var(--font-size-xs)', fontWeight: 600, padding: '0 8px' } }}
                >
                  {isForceSkipping ? t('queue.forceSkipping') : t('queue.forceSkip')}
                </MButton>
              ) : (!isRunningItem || item.stopBy === 'cancel') && (
                <MButton
                  onClick={() => { void onCancelTask(item.id); }}
                  disabled={isCanceling}
                  variant="light"
                  size="xs"
                  color="red"
                  leftSection={isCanceling ? <LoaderCircle size={12} /> : <X size={12} />}
                  styles={{ root: { height: 22, fontSize: 'var(--font-size-xs)', fontWeight: 600, padding: '0 8px' } }}
                >
                  {isCanceling ? t('queue.canceling') : t('queue.cancel')}
                </MButton>
              )}
            </Box>
          </Box>
          {trail && trail.length > 0 && (
            <AgentTraceRows trace={trail} />
          )}
        </Box>
      );
    })}
  </>
);
