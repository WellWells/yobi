import { findCatalogEntry } from './mcpCatalog';
import type { McpConnectionStatus, McpServerView } from './types';

export interface ConnectOnUseFacts {
  status: McpConnectionStatus;
  enabled: boolean;
  builtin: boolean;
  url: string;
  hasTokens: boolean;
  hasManualToken: boolean;
  hasClient: boolean;
}

export function connectsOnUse(facts: ConnectOnUseFacts): boolean {
  if (!facts.enabled) return false;
  if (facts.status === 'connecting') return true;
  if (facts.status === 'connected' || facts.status === 'needs_auth') return false;
  if (facts.builtin) return facts.status === 'disconnected';
  if (facts.hasTokens || facts.hasManualToken) return true;
  const auth = findCatalogEntry(facts.url)?.auth;
  if (auth === 'oauth' || auth === 'token') return false;
  return !facts.hasClient;
}

export function reachableOnSend(server: Pick<McpServerView, 'status' | 'connectOnUse'>): boolean {
  return server.status === 'connected' || server.connectOnUse === true;
}
