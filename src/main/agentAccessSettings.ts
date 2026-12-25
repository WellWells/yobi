import * as path from 'node:path';
import { DEFAULT_AGENT_ACCESS, READ_MODES } from '../shared/agentAccess';
import type { AgentAccess, ReadMode } from '../shared/agentAccess';

export function normalizeAgentAccess(raw: unknown): AgentAccess {
  if (raw === undefined) return { ...DEFAULT_AGENT_ACCESS, allowed: [], blocked: [] };
  const data = (raw && typeof raw === 'object' ? raw : {}) as Partial<AgentAccess>;
  const valid = (s: unknown): s is string => typeof s === 'string' && path.isAbsolute(s) && !s.includes('\0');
  const paths = (value: unknown): string[] => Array.isArray(value)
    ? [...new Set(value.filter(valid).map((s) => path.resolve(s)))]
    : [];
  const allowed = paths(data.allowed);
  const blocked = paths(data.blocked);
  if (!Array.isArray(data.blocked) || !data.blocked.every(valid)) {
    return { mode: 'workspace', allowed: [], blocked, shell: false, clipboard: false, sysinfo: false };
  }
  return {
    mode: READ_MODES.includes(data.mode as ReadMode) ? data.mode as ReadMode : 'workspace',
    allowed, blocked,
    shell: data.shell === true, clipboard: data.clipboard === true, sysinfo: data.sysinfo === true,
  };
}
