import * as path from 'node:path';
import { WORKSPACE_FOLDER, denyReasonForFileTool, getAgentFileRoots, resolveAgentReadPath } from '../flow/agent/agentSandbox';
import { applyAttachmentPolicy, type CallVerdict } from '../thunderbird/attachmentPolicy';
import type { McpCallAccess } from './mcpTypes';

export const NO_LOCAL_DENIAL = (asked: string): string =>
  `access denied: "${asked}" — this chat may not read files on this computer. Only a file the user sent with this request, or one made in this run in ${WORKSPACE_FOLDER}, can be used here. Do not retry another path; tell the user.`;

export function samePath(a: string, b: string): boolean {
  const left = path.resolve(a);
  const right = path.resolve(b);
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}

async function checkedPath(raw: string, access: McpCallAccess): Promise<{ path: string } | { denied: string }> {
  const denied = await denyReasonForFileTool('file_read', { path: raw }, await getAgentFileRoots(), access.readAnywhere === true);
  if (denied) return { denied };
  const abs = await resolveAgentReadPath(raw);
  if (access.localFiles === false && !(access.ownFiles ?? []).some((own) => path.isAbsolute(own) && samePath(own, abs))) return { denied: NO_LOCAL_DENIAL(raw) };
  return { path: abs };
}

export function prepareAttachmentCall(args: Record<string, unknown>, key = 'attachments', access: McpCallAccess = {}): Promise<CallVerdict> {
  return applyAttachmentPolicy(args, (raw) => checkedPath(raw, access), key);
}

export function prepareLineSendCall(args: Record<string, unknown>, access: McpCallAccess = {}): Promise<CallVerdict> {
  const file = args.file;
  if (file === undefined || file === null) return Promise.resolve({ args });
  const list = (Array.isArray(file) ? file : [file]).filter((entry) => entry !== '');
  return prepareAttachmentCall({ ...args, file: list }, 'file', access);
}

export async function preparePollImagesCall(args: Record<string, unknown>, access: McpCallAccess = {}): Promise<CallVerdict> {
  const images = args.images;
  if (!images || typeof images !== 'object' || Array.isArray(images)) return { args };
  const out: Record<string, unknown> = {};
  for (const [choice, raw] of Object.entries(images as Record<string, unknown>)) {
    if (typeof raw !== 'string' || !raw.trim()) {
      out[choice] = raw;
      continue;
    }
    const verdict = await checkedPath(raw, access);
    if ('denied' in verdict) return verdict;
    out[choice] = verdict.path;
  }
  return { args: { ...args, images: out } };
}

export async function prepareReadPathCall(args: Record<string, unknown>, key = 'path', access: McpCallAccess = {}): Promise<CallVerdict> {
  const raw = args[key];
  if (typeof raw !== 'string' || !raw.trim()) return { args };
  const verdict = await checkedPath(raw, access);
  return 'denied' in verdict ? verdict : { args: { ...args, [key]: verdict.path } };
}
