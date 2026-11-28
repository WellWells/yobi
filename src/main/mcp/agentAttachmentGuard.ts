/**
 * The rule every connector that sends a file out shares (mail attachments, LINE's line_send): the
 * file must be one the `/agent` read sandbox would let the model read, so sending a file is never a
 * way around it. The absolute path that passed replaces what the model wrote. `key` names the
 * argument that holds the paths. A run that may not read this computer's files (`access.localFiles`
 * false) gets only the files that are its own.
 */
import * as path from 'node:path';
import { WORKSPACE_FOLDER, denyReasonForFileTool, getAgentFileRoots, resolveAgentReadPath } from '../flow/agent/agentSandbox';
import { applyAttachmentPolicy, type CallVerdict } from '../thunderbird/attachmentPolicy';
import type { McpCallAccess } from './mcpTypes';

const NO_LOCAL_DENIAL = (asked: string): string =>
  `access denied: "${asked}" — this chat may not read files on this computer. Only a file the user sent with this request, or one made in this run in ${WORKSPACE_FOLDER}, can be used here. Do not retry another path; tell the user.`;

function samePath(a: string, b: string): boolean {
  const left = path.resolve(a);
  const right = path.resolve(b);
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}

/** The absolute path a connector may read for `raw`, or why not. */
async function checkedPath(raw: string, access: McpCallAccess): Promise<{ path: string } | { denied: string }> {
  const denied = await denyReasonForFileTool('file_read', { path: raw }, await getAgentFileRoots());
  if (denied) return { denied };
  const abs = await resolveAgentReadPath(raw);
  if (access.localFiles === false && !(access.ownFiles ?? []).some((own) => samePath(own, abs))) return { denied: NO_LOCAL_DENIAL(raw) };
  return { path: abs };
}

export function prepareAttachmentCall(args: Record<string, unknown>, key = 'attachments', access: McpCallAccess = {}): Promise<CallVerdict> {
  return applyAttachmentPolicy(args, (raw) => checkedPath(raw, access), key);
}

/**
 * The `file` of line_send and line_add_album_photos (one path or a list) through the same read sandbox, as a list: an empty
 * string is no path, and a single path is checked like a list of one.
 */
export function prepareLineSendCall(args: Record<string, unknown>, access: McpCallAccess = {}): Promise<CallVerdict> {
  const file = args.file;
  if (file === undefined || file === null) return Promise.resolve({ args });
  const list = (Array.isArray(file) ? file : [file]).filter((entry) => entry !== '');
  return prepareAttachmentCall({ ...args, file: list }, 'file', access);
}

/** One path a connector reads and sends out: the same check, and the absolute path that passed. */
export async function prepareReadPathCall(args: Record<string, unknown>, key = 'path', access: McpCallAccess = {}): Promise<CallVerdict> {
  const raw = args[key];
  if (typeof raw !== 'string' || !raw.trim()) return { args };
  const verdict = await checkedPath(raw, access);
  return 'denied' in verdict ? verdict : { args: { ...args, [key]: verdict.path } };
}
