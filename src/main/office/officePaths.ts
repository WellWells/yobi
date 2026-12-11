import { existsSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import {
  WORKSPACE_FOLDER, agentWorkspaceDir, denyReasonForFileTool, getAgentFileRoots, isWithinRootsReal, resolveAgentReadPath,
} from '../flow/agent/agentSandbox';
import type { OfficePathPolicy } from './officeCommand';
import { NO_LOCAL_DENIAL, samePath } from '../mcp/agentAttachmentGuard';
import type { McpCallAccess } from '../mcp/mcpTypes';

export const OFFICE_FOLDER_NAME = 'Office';

const WRITE_DENIAL = (asked: string): string =>
  `access denied: this would write "${asked}". This tool writes only inside the Office folder of the ${WORKSPACE_FOLDER.replace(/^the /, '')}: give a plain file name (e.g. report.xlsx) and tell the user where it is. Any other file (including the rest of the workspace) can be read, not changed: create the edited copy under a new plain name.`;

async function readDenial(abs: string, asked: string, roots: string[], readAnywhere: boolean): Promise<string | null> {
  const reason = await denyReasonForFileTool('file_read', { path: abs }, roots, readAnywhere);
  return reason === null ? null : reason.split(abs).join(asked);
}

export async function officeWorkspaceDir(): Promise<string> {
  const dir = path.join(await agentWorkspaceDir(), OFFICE_FOLDER_NAME);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

function within(dir: string, file: string): string | null {
  const rel = path.relative(dir, file);
  return rel === '' || rel.startsWith('..') || path.isAbsolute(rel) ? null : rel;
}

async function resolveOfficePath(word: string, workspace: string, officeDir: string): Promise<string> {
  const read = await resolveAgentReadPath(word);
  const trimmed = word.trim();
  if (path.isAbsolute(trimmed) || trimmed.startsWith('~')) return read;
  const rel = within(workspace, read);
  if (rel === null || within(officeDir, read) !== null) return read;
  const own = path.join(officeDir, rel);
  if (existsSync(own)) return own;
  return existsSync(read) ? read : own;
}

export async function officePathPolicy(readAnywhere = false): Promise<OfficePathPolicy> {
  const readRoots = await getAgentFileRoots();
  const workspace = await agentWorkspaceDir();
  const officeDir = await officeWorkspaceDir();
  return {
    platform: process.platform,
    resolve: (word) => resolveOfficePath(word, workspace, officeDir),
    checkRead: (abs, asked) => readDenial(abs, asked, readRoots, readAnywhere),
    checkWrite: async (abs, asked) => {
      if (await denyReasonForFileTool('file_read', { path: abs }, readRoots, true)) return WRITE_DENIAL(asked);
      return (await isWithinRootsReal(abs, [officeDir])) ? null : WRITE_DENIAL(asked);
    },
    isRootDir: (segment) => /^[\w.-]+$/.test(segment) && existsSync(path.posix.join('/', segment)),
  };
}

export function ownFilesOnly(base: OfficePathPolicy, access: McpCallAccess): OfficePathPolicy {
  if (access.localFiles !== false) return base;
  const own = async (abs: string): Promise<boolean> => {
    for (const file of access.ownFiles ?? []) {
      if (samePath(path.isAbsolute(file) ? file : await base.resolve(file), abs)) return true;
    }
    return false;
  };
  return {
    ...base,
    checkRead: async (abs, asked) => (await base.checkRead(abs, asked)) ?? ((await own(abs)) ? null : NO_LOCAL_DENIAL(asked)),
    checkWrite: async (abs, asked) => (await base.checkWrite(abs, asked)) ?? ((await own(abs)) || !existsSync(abs) ? null : NO_LOCAL_DENIAL(asked)),
  };
}
