import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { numberedFileName } from '../../../shared/ytdl';
import { recordDownloads } from '../../downloadsCache';
import { renameWhenUnlocked } from '../../managedTools/rename';

export async function reserveName(dir: string, fileName: string): Promise<string> {
  for (let n = 1; n < 1_000; n++) {
    const candidate = n === 1 ? fileName : numberedFileName(fileName, n);
    try {
      await (await fs.open(path.join(dir, candidate), 'wx')).close();
      return candidate;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
  }
  const fallback = numberedFileName(fileName, Date.now());
  await (await fs.open(path.join(dir, fallback), 'wx')).close();
  return fallback;
}

export async function moveFile(from: string, to: string): Promise<void> {
  try {
    await renameWhenUnlocked(from, to);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EXDEV') throw err;
    await fs.copyFile(from, to);
    await fs.rm(from, { force: true });
  }
}

export async function saveIntoFolder(file: string, folder: string, fileName: string, source?: string): Promise<string> {
  await fs.mkdir(folder, { recursive: true });
  const finalPath = path.join(folder, await reserveName(folder, fileName));
  try {
    await moveFile(file, finalPath);
  } catch (err) {
    await fs.rm(finalPath, { force: true }).catch(() => {});
    throw err;
  }
  await recordDownloads([finalPath], Date.now(), source).catch(() => {});
  return finalPath;
}
