import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import { UPLOADABLE_EXTENSIONS } from '../../shared/attachmentFormats';

const TEMP_DIR_NAME = 'yobi-telegram-media';
const ORPHAN_MAX_AGE_MS = 6 * 60 * 60 * 1_000;

export function botMediaTempDir(): string {
  return path.join(os.tmpdir(), TEMP_DIR_NAME);
}

// SECURITY: the incoming name is attacker-controlled. Always generate the stem, and keep the
export const TOOL_MEDIA_EXTENSIONS: readonly string[] = [
  'mp4', 'm4v', 'mov', 'mkv', 'webm', 'avi', 'wmv', 'flv', '3gp', 'mpg', 'mpeg',
  'mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'oga', 'opus', 'wma', 'amr',
];
const KEPT_EXTENSIONS: ReadonlySet<string> = new Set([...UPLOADABLE_EXTENSIONS, 'txt', ...TOOL_MEDIA_EXTENSIONS]);

export function safeLocalFileName(originalName: string | undefined, fallbackExt: string): string {
  const raw = (originalName ?? '').trim().toLowerCase();
  const base = raw.replace(/\\/g, '/').split('/').pop() ?? '';
  const dot = base.lastIndexOf('.');
  const candidate = dot > 0 ? base.slice(dot + 1) : '';
  const ext = KEPT_EXTENSIONS.has(candidate) ? candidate : fallbackExt;
  return `${Date.now()}-${randomUUID().slice(0, 8)}.${ext}`;
}

export async function readTextAttachment(filePath: string): Promise<string | null> {
  const bytes = await fs.readFile(filePath);
  const head = bytes.subarray(0, 8_192);
  if (head.includes(0)) return null;
  return bytes.toString('utf8');
}

export async function deleteTempAttachments(paths: readonly string[], dir: string = botMediaTempDir()): Promise<void> {
  await Promise.all(paths.map(async (target) => {
    const resolved = path.resolve(target);
    if (path.dirname(resolved) !== path.resolve(dir)) return;
    await fs.rm(resolved, { force: true }).catch(() => {});
  }));
}

export async function sweepOrphanTempAttachments(dir: string = botMediaTempDir()): Promise<number> {
  let removed = 0;
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const cutoff = Date.now() - ORPHAN_MAX_AGE_MS;
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const full = path.join(dir, entry.name);
      const stat = await fs.stat(full).catch(() => null);
      if (!stat || stat.mtimeMs > cutoff) continue;
      await fs.rm(full, { force: true }).catch(() => {});
      removed += 1;
    }
  } catch {
  }
  return removed;
}
