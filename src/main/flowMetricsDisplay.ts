import type { FlowMetricsSnapshot, FlowRunMetrics } from '../shared/flowMetrics';
import { localizeUserFacingError } from './i18n';

type Strings = Record<string, string>;

function shownMessage(raw: string, strings: Strings): string {
  return localizeUserFacingError(raw, strings);
}

function localizeFlows(flows: Record<string, FlowRunMetrics>, strings: Strings): Record<string, FlowRunMetrics> {
  const result: Record<string, FlowRunMetrics> = {};
  for (const [flowId, flow] of Object.entries(flows)) {
    const steps: FlowRunMetrics['steps'] = {};
    for (const [stepId, step] of Object.entries(flow.steps)) {
      steps[stepId] = step.samples.length === 0
        ? step
        : {
          ...step,
          samples: step.samples.map((sample) => ({
            ...sample,
            message: shownMessage(sample.message, strings),
          })),
        };
    }
    result[flowId] = { ...flow, steps };
  }
  return result;
}

export function localizeFlowSnapshot(data: FlowMetricsSnapshot, strings: Strings): FlowMetricsSnapshot {
  const daily: FlowMetricsSnapshot['daily'] = {};
  for (const [date, flows] of Object.entries(data.daily)) daily[date] = localizeFlows(flows, strings);
  return { ...data, flows: localizeFlows(data.flows, strings), daily };
}
