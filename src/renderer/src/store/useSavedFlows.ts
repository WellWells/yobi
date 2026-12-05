import { useMemo } from 'react';
import { useFlowStore } from './useFlowStore';
import type { FlowDefinition } from '../../../shared/types';

export function useSavedFlows(): FlowDefinition[] {
  const order = useFlowStore((s) => s.flows.map((flow) => flow.id).join('\n'));
  const saved = useFlowStore((s) => s.savedFlows);
  return useMemo(() => {
    if (!order) return [];
    return order.split('\n').map((id) => saved[id]).filter((flow): flow is FlowDefinition => Boolean(flow));
  }, [order, saved]);
}
