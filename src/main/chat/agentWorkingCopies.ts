import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { writeFileAtomic } from '../atomicWrite';
import { sendLog } from '../helpers';
import { agentReadPathFor } from '../flow/agent/agentSandbox';
import { officeWorkspaceDir } from '../office/officePaths';
import { reserveName } from '../flow/skills/savedDownloads';
import { isByokImageFile } from '../../shared/attachmentFormats';
import { isByokTargetUrl } from '../../shared/types';
import { TOOL_MEDIA_EXTENSIONS } from '../botChat/mediaTemp';

const WORKING_EXT = /\.(?:docx|xlsx|pptx|csv|tsv)$/i;
const MAX_COPIES = 10;

export function isOfficeAttachment(file: string): boolean {
  return WORKING_EXT.test(file);
}

export async function officeWorkingCopies(attachments: readonly string[], workspaceDir?: string): Promise<string[]> {
  const files = attachments.filter(isOfficeAttachment).slice(0, MAX_COPIES);
  if (files.length === 0) return [];
  const dir = workspaceDir ?? await officeWorkspaceDir();
  const names: string[] = [];
  for (const file of files) {
    let target = '';
    try {
      await fs.mkdir(dir, { recursive: true });
      target = path.join(dir, await reserveName(dir, path.basename(file)));
      await writeFileAtomic(target, await fs.readFile(file));
      const name = await agentReadPathFor(target);
      if (name) names.push(name);
    } catch (err) {
      if (target) await fs.rm(target, { force: true }).catch(() => {});
      sendLog(`⚠️ [Agent] Attachment working copy not made: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return names;
}

export function modelUploads(providerUrl: string, attachments: readonly string[] | undefined): string[] | undefined {
  if (!attachments) return undefined;
  const shown = attachments.filter((file) => !isToolMediaFile(file));
  return isByokTargetUrl(providerUrl) ? shown.filter((file) => isByokImageFile(undefined, file)) : shown;
}

const TOOL_MEDIA = new Set(TOOL_MEDIA_EXTENSIONS);

export function isToolMediaFile(file: string): boolean {
  return TOOL_MEDIA.has(path.extname(file).slice(1).toLowerCase());
}

export async function attachedFileNames(
  attachments: readonly string[] | undefined,
  workingCopies: readonly string[] | undefined,
): Promise<string[]> {
  const names = [...(workingCopies ?? [])];
  for (const file of attachments ?? []) {
    if (workingCopies !== undefined && isOfficeAttachment(file)) continue;
    const name = await agentReadPathFor(file);
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}
