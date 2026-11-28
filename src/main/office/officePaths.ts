/**
 * Where the Office connector's paths point and what it may change. It writes without asking, so it
 * writes only in its own folder inside the workspace (Downloads/Yobi/Office): the workspace itself
 * also holds the user's downloads and saved mail attachments, which a call must never change. It
 * reads everything the /agent file tools read.
 */
import { existsSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import {
  WORKSPACE_FOLDER, agentWorkspaceDir, denyReasonForFileTool, getAgentFileRoots, isWithinRootsReal, resolveAgentReadPath,
} from '../flow/agent/agentSandbox';
import type { OfficePathPolicy } from './officeCommand';

/** The connector's folder inside the workspace. */
export const OFFICE_FOLDER_NAME = 'Office';

const READ_DENIAL = (asked: string): string =>
  `access denied: "${asked}" is outside the folders this agent may read (${WORKSPACE_FOLDER}, Documents, Downloads, Desktop, and chat-media). Do not retry it or a variation of it — ask the user to place the file in one of those folders.`;
const WRITE_DENIAL = (asked: string): string =>
  `access denied: this would write "${asked}". This tool writes only inside the Office folder of the ${WORKSPACE_FOLDER.replace(/^the /, '')}: give a plain file name (e.g. report.xlsx) and tell the user where it is. Any other file (Documents, Downloads, Desktop, chat-media, the rest of the workspace) can be read, not changed: create the edited copy under a new plain name.`;

/** Downloads/Yobi/Office, made when missing. */
export async function officeWorkspaceDir(): Promise<string> {
  const dir = path.join(await agentWorkspaceDir(), OFFICE_FOLDER_NAME);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

function within(dir: string, file: string): string | null {
  const rel = path.relative(dir, file);
  return rel === '' || rel.startsWith('..') || path.isAbsolute(rel) ? null : rel;
}

/**
 * A path the model wrote, as the Office connector takes it: what the file tools resolve, except
 * that a relative name in the workspace means the connector's folder first — its own file when
 * there is one, else the workspace file of that name, else a new file in its folder.
 */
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

export async function officePathPolicy(): Promise<OfficePathPolicy> {
  const readRoots = await getAgentFileRoots();
  const workspace = await agentWorkspaceDir();
  const officeDir = await officeWorkspaceDir();
  return {
    platform: process.platform,
    resolve: (word) => resolveOfficePath(word, workspace, officeDir),
    checkRead: async (abs, asked) => ((await denyReasonForFileTool('file_read', { path: abs }, readRoots)) ? READ_DENIAL(asked) : null),
    checkWrite: async (abs, asked) => {
      // A credential-looking name is refused even in the connector's folder, as for reads.
      if (await denyReasonForFileTool('file_read', { path: abs }, readRoots)) return WRITE_DENIAL(asked);
      return (await isWithinRootsReal(abs, [officeDir])) ? null : WRITE_DENIAL(asked);
    },
    isRootDir: (segment) => /^[\w.-]+$/.test(segment) && existsSync(path.posix.join('/', segment)),
  };
}
