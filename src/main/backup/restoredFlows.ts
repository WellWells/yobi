import { sameFlowContent } from '../../shared/flowVersions';
import type { FlowDefinition } from '../../shared/types';
import { HELD_STEP_TYPES } from '../../shared/flowAtComputer';

export function holdUnreviewedFlows(
  incoming: readonly FlowDefinition[],
  current: readonly FlowDefinition[],
): { flows: FlowDefinition[]; paused: number } {
  const here = new Map(current.map((flow) => [flow.id, flow]));
  let paused = 0;
  const flows = incoming.map((flow) => {
    if (!flow?.enabled || !Array.isArray(flow.steps)) return flow;
    if (!flow.steps.some((step) => HELD_STEP_TYPES.has(step?.type))) return flow;
    const known = here.get(flow.id);
    if (known?.enabled && sameFlowContent(known, flow)) return flow;
    paused += 1;
    return { ...flow, enabled: false };
  });
  return { flows, paused };
}
