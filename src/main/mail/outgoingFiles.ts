import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { prepareAttachmentCall } from '../mcp/agentAttachmentGuard';
import type { McpCallAccess } from '../mcp/mcpTypes';

export interface OutgoingFile {
  raw: string;
  name: string;
  size?: number;
  modified?: number;
  refused?: string;
}

export async function inspectFiles(paths: readonly string[], access: McpCallAccess = { readAnywhere: true }): Promise<OutgoingFile[]> {
  return Promise.all(paths.map(async (raw) => {
    const name = path.basename(raw.replace(/\\/g, '/'));
    const verdict = await prepareAttachmentCall({ attachments: [raw] }, 'attachments', access);
    if ('denied' in verdict) return { raw, name, refused: verdict.denied };
    const [file] = verdict.args.attachments as string[];
    const stat = await fs.stat(file).catch(() => null);
    if (!stat?.isFile()) return { raw, name, refused: `"${raw}" is not a file that can be attached: there is no such file` };
    return { raw, name: path.basename(file), size: stat.size, modified: Math.round(stat.mtimeMs) };
  }));
}
