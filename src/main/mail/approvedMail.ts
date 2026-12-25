import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { ApprovedFacts } from '../mcp/approvedFacts';

export interface ApprovedFile { size: number; modified: number }

export interface ApprovedMail extends ApprovedFacts {
  from: string;
  files: readonly ApprovedFile[];
}

export interface LoadedFile { filename: string; content: Buffer }

export async function loadFiles(paths: readonly string[], approved?: readonly ApprovedFile[]): Promise<LoadedFile[]> {
  if (approved && approved.length !== paths.length) throw new Error('The files are not the ones the user approved, so nothing was sent.');
  return Promise.all(paths.map(async (file, index) => {
    const filename = path.basename(file);
    const handle = await fs.open(file, 'r');
    try {
      const content = await handle.readFile();
      const modified = Math.round((await handle.stat()).mtimeMs);
      const held = approved?.[index];
      if (held && (content.length !== held.size || modified !== held.modified)) {
        throw new Error(`"${filename}" changed after the user approved the mail, so nothing was sent. Propose it again so they can see the file as it is now.`);
      }
      return { filename, content };
    } finally {
      await handle.close();
    }
  }));
}
