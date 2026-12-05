export const MANAGED_TOOL_ROWS = [
  { id: 'officecli', name: 'OfficeCLI', homepage: 'https://github.com/iOfficeAI/OfficeCLI' },
] as const;

export type ManagedToolId = typeof MANAGED_TOOL_ROWS[number]['id'];

export function isManagedToolId(value: unknown): value is ManagedToolId {
  return MANAGED_TOOL_ROWS.some((row) => row.id === value);
}

export type ManagedToolSource = 'custom' | 'managed' | 'system';

export interface ManagedToolCopy {
  source: ManagedToolSource;
  path: string;
  version: string;
}

export interface ManagedToolProgress {
  phase: 'download' | 'verify' | 'test';
  receivedBytes: number;
  totalBytes: number;
}

export interface ManagedToolState {
  id: ManagedToolId;
  name: string;
  homepage: string;
  supported: boolean;
  installing: boolean;
  progress?: ManagedToolProgress;
  active?: ManagedToolCopy;
  managedVersion?: string;
  customPath?: string;
  downloadBytes: number;
  minVersion: string;
  lastCheckedAt?: string;
  installError?: string;
}
