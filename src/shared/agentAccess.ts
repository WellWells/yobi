export const READ_MODES = ['local', 'selected', 'workspace'] as const;
export type ReadMode = typeof READ_MODES[number];
export const ACCESS_TOOLS = ['shell', 'clipboard', 'sysinfo'] as const;
export type AccessTool = typeof ACCESS_TOOLS[number];
export type FolderList = 'allowed' | 'blocked';

export interface AgentAccess extends Record<AccessTool, boolean> {
  mode: ReadMode;
  allowed: string[];
  blocked: string[];
}

export const DEFAULT_AGENT_ACCESS: AgentAccess = {
  mode: 'local', allowed: [], blocked: [], shell: true, clipboard: true, sysinfo: true,
};

export function limitsAgentFiles(access: AgentAccess): boolean {
  return access.mode !== 'local' || access.blocked.length > 0;
}

export function limitsAgentFlows(access: AgentAccess): boolean {
  return limitsAgentFiles(access) || ACCESS_TOOLS.some((tool) => !access[tool]);
}

export type AccessReason = 'allowed' | 'protected' | 'blocked' | 'outside' | 'nonlocal' | 'workspace' | 'account';

export type AccessRequest =
  | { action: 'get' }
  | { action: 'check'; kind: 'file' | 'folder' }
  | { action: 'add'; list: FolderList }
  | { action: 'remove'; list: FolderList; path: string }
  | { action: 'mode'; mode: ReadMode }
  | { action: 'tool'; tool: AccessTool; enabled: boolean };

export interface AgentAccessView {
  settings: AgentAccess;
  workspace: string;
  check?: { path: string; read: AccessReason; write: AccessReason };
  issue?: 'nonlocal' | 'duplicate' | 'failed';
}
