import type { FlowDefinition } from '../../shared/types';
import type { SendPlatform } from './yobiSend';

export interface YobiControlHost {
  listFlows: () => FlowDefinition[];
  setFlowsEnabled: (ids: readonly string[], enabled: boolean) => Promise<string[]>;
  queueSize: () => number;
  botReady: (platform: SendPlatform) => Promise<void>;
  sendToChat: (platform: SendPlatform, chatId: string, text: string, signal: AbortSignal) => Promise<void>;
}

let host: YobiControlHost | null = null;

export function setYobiControlHost(next: YobiControlHost): void {
  host = next;
}

export function getYobiControlHost(): YobiControlHost | null {
  return host;
}
