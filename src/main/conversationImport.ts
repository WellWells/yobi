import * as path from 'node:path';
import * as fs from 'node:fs/promises';
import dayjs from 'dayjs';
import type { ConversationImportResult } from '../shared/types';
import { writeFileAtomic } from './atomicWrite';
import { buildOutputFile, buildSafeFileNameFromTitle, getUniquePath } from './files';
import { listConversationFiles } from './conversationIndex';
import type { ConversationHeadingAliases } from '../shared/conversationDoc';
import { comparableConversationText, withoutConversationId } from '../shared/conversationHistory';
import { withoutPin } from '../shared/conversationPin';

export const IMPORTABLE_EXTENSIONS: ReadonlySet<string> = new Set(['.md', '.markdown']);
export const IMPORT_MAX_BYTES = 10 * 1024 * 1024;
export const IMPORT_MAX_FILES = 200;

export type ConversationImportOutcome = Omit<ConversationImportResult, 'files'>;

function isInside(dir: string, target: string): boolean {
  const relative = path.relative(dir, target);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

export async function findEarlierCopy(root: string, stem: string, content: string): Promise<string | null> {
  const wanted = comparableConversationText(content);
  const candidates = (await listConversationFiles(root)).filter((candidate) => {
    const name = path.basename(candidate);
    return name === `${stem}.md` || name.startsWith(`${stem}-`) || name.startsWith(`${stem} (`);
  });
  for (const candidate of candidates) {
    try {
      if (comparableConversationText(await fs.readFile(candidate, 'utf-8')) === wanted) return candidate;
    } catch {
    }
  }
  return null;
}

function safeStem(sourcePath: string): string {
  return buildSafeFileNameFromTitle(path.basename(sourcePath, path.extname(sourcePath)));
}

function targetFileName(
  sourcePath: string,
  content: string,
  outputDir: string,
  aliases: ConversationHeadingAliases,
): string {
  const stem = safeStem(sourcePath);
  const plain = `${stem}.md`;
  if (buildOutputFile(path.join(outputDir, plain), content, aliases).timestamp) return plain;
  return `${stem}-${dayjs().format('YYYY-MM-DD-HH-mm-ss')}.md`;
}

export async function importConversationFiles(
  sourcePaths: unknown,
  outputDir: string,
  aliases: ConversationHeadingAliases,
): Promise<ConversationImportOutcome> {
  const outcome: ConversationImportOutcome = { imported: [], existing: [], skipped: 0, failed: 0 };
  if (!Array.isArray(sourcePaths)) return outcome;
  const root = path.resolve(outputDir);
  const seen = new Set<string>();

  for (const raw of sourcePaths.slice(0, IMPORT_MAX_FILES)) {
    if (typeof raw !== 'string' || !path.isAbsolute(raw)) {
      outcome.failed += 1;
      continue;
    }
    const source = path.resolve(raw);
    const key = source.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    if (!IMPORTABLE_EXTENSIONS.has(path.extname(source).toLowerCase())) {
      outcome.skipped += 1;
      continue;
    }
    try {
      const stat = await fs.stat(source);
      if (!stat.isFile() || stat.size > IMPORT_MAX_BYTES) {
        outcome.failed += 1;
        continue;
      }
      if (isInside(root, source)) {
        outcome.existing.push(source);
        continue;
      }
      const content = await fs.readFile(source, 'utf-8');
      const earlier = await findEarlierCopy(root, safeStem(source), content);
      if (earlier) {
        outcome.existing.push(earlier);
        continue;
      }
      await fs.mkdir(root, { recursive: true });
      const target = await getUniquePath(path.join(root, targetFileName(source, content, root, aliases)), '');
      await writeFileAtomic(target, withoutPin(withoutConversationId(content)));
      outcome.imported.push(target);
    } catch {
      outcome.failed += 1;
    }
  }
  return outcome;
}
