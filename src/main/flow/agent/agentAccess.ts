import { AsyncLocalStorage } from 'node:async_hooks';
import * as path from 'node:path';
import { DEFAULT_AGENT_ACCESS, limitsAgentFiles, limitsAgentFlows } from '../../../shared/agentAccess';
import type { AccessReason, AgentAccess } from '../../../shared/agentAccess';
import type { AgentToolScope } from './agentTools';
import { isNonLocal, resolveReal } from './rootContainment';
import { isRemoteDrive } from './localVolumes';

let current = (): AgentAccess => DEFAULT_AGENT_ACCESS;

interface AttachmentContext {
  files: () => readonly string[];
  roots: () => string[];
}

const attachments = new AsyncLocalStorage<AttachmentContext>();

export function withRunAttachments<T>(context: AttachmentContext, run: () => T): T {
  return attachments.run(context, run);
}

async function isRunAttachment(target: string, resolved: string): Promise<boolean> {
  const context = attachments.getStore();
  if (!context || !context.files().some((file) => path.relative(file, target) === '')) return false;
  const folder = path.dirname(target);
  if (!context.roots().some((dir) => path.relative(dir, folder) === '')) return false;
  const expected = path.join(await resolveReal(folder), path.basename(target));
  return path.relative(expected, resolved) === '';
}

export function bindAgentAccess(source: () => AgentAccess): void {
  current = source;
}

export function agentAccess(): AgentAccess {
  return current();
}

export function permitsTool(name: string, access = current()): boolean {
  switch (name) {
    case 'shell': return access.shell && !limitsAgentFiles(access);
    case 'sysinfo': case 'clipboard': return access[name];
    case 'ai_usage': return access.sysinfo && permitsTool('shell', access);
    case 'assess_flow': case 'build_flow': case 'edit_flow': case 'run_flow': return !limitsAgentFlows(access);
    default: return true;
  }
}

export function limitToolScope(scope: AgentToolScope): AgentToolScope {
  const access = current();
  if (!limitsAgentFlows(access)) return scope;
  return { ...scope, flows: false, skills: scope.skills.filter((tool) => permitsTool(tool, access)) };
}

function contains(root: string, target: string, exclude = false): boolean {
  const fold = (p: string): string => process.platform === 'darwin' ? p.normalize('NFC') : p;
  const comparable = (p: string): string => exclude && process.platform !== 'linux' ? fold(p).toLowerCase() : fold(p);
  const rel = path.relative(comparable(root), comparable(target));
  return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${path.sep}`);
}

export type ReadFilter = (target: string, real?: string, wholeTree?: boolean) => Promise<AccessReason>;

export async function readFilter(
  workspace: string, access = current(), validatedDirectory?: string,
): Promise<ReadFilter | undefined> {
  if (!limitsAgentFiles(access)) return undefined;
  const local = async (dir: string): Promise<string | null> => {
    if (isNonLocal(dir) || await isRemoteDrive(dir)) return null;
    return resolveReal(dir);
  };
  const realBlocked = await Promise.all(access.blocked.map(local));
  const excluded = [...access.blocked, ...realBlocked.filter((dir): dir is string => dir !== null)];
  const roots = access.mode === 'local' ? [] : [workspace, ...(access.mode === 'selected' ? access.allowed : [])].filter(Boolean);
  const permitted = (await Promise.all(roots.map((dir) => dir === workspace ? resolveReal(dir) : local(dir))))
    .filter((dir): dir is string => dir !== null);
  const listed = validatedDirectory ? await resolveReal(validatedDirectory) : undefined;
  return async (target, real, wholeTree = false) => {
    const denied = (p: string): boolean => excluded.some((dir) => contains(dir, p, true) || (wholeTree && contains(p, dir, true)));
    if (denied(target)) return 'blocked';
    const resolved = real ?? (listed ? await resolveReal(target) : await local(target));
    if (!resolved) return 'nonlocal';
    if (isNonLocal(resolved) && !real && !(listed && contains(listed, resolved))) return 'nonlocal';
    if (denied(resolved)) return 'blocked';
    if (access.mode !== 'local' && !permitted.some((dir) => contains(dir, resolved))) {
      if (wholeTree || !(await isRunAttachment(target, resolved))) return 'outside';
    }
    return 'allowed';
  };
}
