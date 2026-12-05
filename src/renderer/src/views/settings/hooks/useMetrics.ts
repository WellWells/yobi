import { useCallback, useEffect, useMemo, useState } from 'react';
import { byokApi, flowMetricsApi, ipcEvents, metricsApi } from '../../../api/electronApi';
import { usePageOnScreen } from '../FreezeWhileHidden';
import type { ByokInstanceSnapshot, MetricsSnapshot } from '../../../../../shared/types';
import type { FlowMetricsSnapshot } from '../../../../../shared/flowMetrics';
import type { ConversationTokenStats } from '../../../../../shared/tokenEstimate';

interface MetricsData {
  snapshot: MetricsSnapshot | null;
  flowSnapshot: FlowMetricsSnapshot | null;
  enabled: boolean;
  conversationTokens: ConversationTokenStats | null;
  byokInstances: ByokInstanceSnapshot[];
}

const EMPTY: MetricsData = { snapshot: null, flowSnapshot: null, enabled: true, conversationTokens: null, byokInstances: [] };

function settle<T>(promise: Promise<T>): Promise<T | undefined> {
  return promise.catch(() => undefined);
}

export function useMetrics() {
  const [data, setData] = useState<MetricsData>(EMPTY);
  const onScreen = usePageOnScreen();

  useEffect(() => {
    if (!onScreen) return undefined;
    let live = true;
    const merge = (part: Partial<MetricsData>) => {
      if (live) setData((prev) => ({ ...prev, ...part }));
    };
    void Promise.all([
      settle(metricsApi.getEnabled()),
      settle(metricsApi.get()),
      settle(flowMetricsApi.get()),
      settle(metricsApi.getConversationTokens()),
      settle(byokApi.getSettings()),
    ]).then(([enabled, snapshot, flowSnapshot, conversationTokens, byok]) => {
      const part: Partial<MetricsData> = {};
      if (enabled !== undefined) part.enabled = enabled;
      if (snapshot !== undefined) part.snapshot = snapshot;
      if (flowSnapshot !== undefined) part.flowSnapshot = flowSnapshot;
      if (conversationTokens !== undefined) part.conversationTokens = conversationTokens;
      if (byok !== undefined) part.byokInstances = byok.instances;
      merge(part);
    });
    const offMetrics = ipcEvents.onMetricsChanged((snapshot) => {
      merge({ snapshot });
      void settle(metricsApi.getConversationTokens()).then((conversationTokens) => {
        if (conversationTokens !== undefined) merge({ conversationTokens });
      });
    });
    const offFlow = ipcEvents.onFlowMetricsChanged((flowSnapshot) => merge({ flowSnapshot }));
    return () => {
      live = false;
      offMetrics();
      offFlow();
    };
  }, [onScreen]);

  const { enabled } = data;
  const handleToggleEnabled = useCallback(async () => {
    const next = !enabled;
    await metricsApi.updateEnabled(next);
    setData((prev) => ({ ...prev, enabled: next }));
  }, [enabled]);

  const handleReset = useCallback(async () => {
    const snapshot = await metricsApi.reset();
    const flowSnapshot = await settle(flowMetricsApi.get());
    setData((prev) => ({ ...prev, snapshot, ...(flowSnapshot !== undefined ? { flowSnapshot } : {}) }));
  }, []);

  return useMemo(() => ({ ...data, handleToggleEnabled, handleReset }), [data, handleToggleEnabled, handleReset]);
}
