import type { FlowDefinition } from '../../shared/types';

export interface YobiControlHost {
  listFlows: () => FlowDefinition[];
  setFlowsEnabled: (ids: readonly string[], enabled: boolean) => Promise<string[]>;
  queueSize: () => number;
}

let host: YobiControlHost | null = null;

export function setYobiControlHost(next: YobiControlHost): void {
  host = next;
}

export function getYobiControlHost(): YobiControlHost | null {
  return host;
}
