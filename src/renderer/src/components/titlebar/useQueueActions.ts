import { useCallback, useState } from 'react';
import { agentApi } from '../../api/electronApi';
import { useAgentRunStore } from '../../store/useAgentRunStore';
import type { QueueItemsProps } from './QueuePopover';

export function useQueueActions(): Omit<QueueItemsProps, 'items' | 't'> {
  const agentTraces = useAgentRunStore((state) => state.traces);
  const [cancelingTaskIds, setCancelingTaskIds] = useState<Record<string, boolean>>({});
  const [isForceSkipping, setIsForceSkipping] = useState(false);

  const onCancelAgent = useCallback((runId: string): void => { void agentApi.cancel(runId); }, []);
  const onCancelTask = useCallback(async (taskId: string): Promise<void> => {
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
  const onForceSkip = useCallback(async (taskId: string): Promise<void> => {
    setIsForceSkipping(true);
    try {
      await window.electronAPI.forceSkipActiveTask(taskId);
    } finally {
      setIsForceSkipping(false);
    }
  }, []);

  return { agentTraces, cancelingTaskIds, isForceSkipping, onCancelTask, onForceSkip, onCancelAgent };
}
