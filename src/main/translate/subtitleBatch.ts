import * as path from 'node:path';
import { ToolError } from '../mcp/inProcessServer';
import { BATCH_BUDGET_MS, MAX_BATCH_FILES } from './translateLimits';
import { namedInLanguage, translatedFileName } from './subtitleNames';
import { SUBTITLE_EXTENSIONS, subtitleKind } from './subtitleDocument';

export interface FolderEntry {
  name: string;
  isDirectory: boolean;
}

export interface OneSaved {
  saved_as: string;
  where: 'beside' | 'workspace';
  why?: string;
  lines: number;
  translated: number;
}

export interface BatchDeps {
  listFolder: (dir: string) => Promise<FolderEntry[]>;
  isFile: (file: string) => Promise<boolean>;
  canRead: (file: string, folder: string, readAnywhere: boolean) => Promise<boolean>;
  outputExists: (fileName: string, besideDir?: string, batchFolder?: string) => Promise<boolean>;
  shownPath: (dir: string) => Promise<string | null>;
  now: () => number;
}

export interface BatchRequest {
  folder: string;
  pattern: string;
  toTag: string;
  fromTag: string | null;
  beside: boolean;
  signal: AbortSignal;
  translateOne: (file: string, fileName: string, besideDir: string | undefined) => Promise<OneSaved>;
}

function wildcardMatch(glob: readonly string[], name: readonly string[]): boolean {
  let g = 0;
  let n = 0;
  let star = -1;
  let resume = 0;
  while (n < name.length) {
    if (g < glob.length && (glob[g] === '?' || glob[g] === name[n])) {
      g += 1;
      n += 1;
    } else if (g < glob.length && glob[g] === '*') {
      star = g;
      g += 1;
      resume = n;
    } else if (star >= 0) {
      g = star + 1;
      resume += 1;
      n = resume;
    } else {
      return false;
    }
  }
  while (g < glob.length && glob[g] === '*') g += 1;
  return g === glob.length;
}

export function patternMatcher(raw: string): (name: string) => boolean {
  const pattern = raw.trim();
  if (!pattern) return () => true;
  if (/[\\/]/.test(pattern)) {
    throw new ToolError('invalid_pattern', 'pattern matches file names in the folder, so it may not contain / or \\. Put the folder in path and only the name part (e.g. *.eng.srt) in pattern.');
  }
  const glob = Array.from((/[*?]/.test(pattern) ? pattern : `*${pattern}`).toLowerCase());
  return (name) => wildcardMatch(glob, Array.from(name.toLowerCase()));
}

const WORKSPACE = 'the workspace folder (Downloads/Yobi)';

function savedTo(where: ReadonlySet<OneSaved['where']>, beside: boolean): string {
  if (where.has('beside') && where.has('workspace')) return `beside the originals at first, then ${WORKSPACE} (see why)`;
  return where.has('beside') || (where.size === 0 && beside) ? 'beside the originals' : WORKSPACE;
}

const naturalOrder =(a: string, b: string): number => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

interface Failed {
  file: string;
  error: string;
  message: string;
}

export async function runSubtitleBatch(deps: BatchDeps, req: BatchRequest): Promise<Record<string, unknown>> {
  const matches = patternMatcher(req.pattern);
  const entries = await deps.listFolder(req.folder);
  const subfolders = entries.filter((entry) => entry.isDirectory && !entry.name.startsWith('.')).length;
  const subtitles = entries.filter((entry) => !entry.isDirectory && !entry.name.startsWith('.') && subtitleKind(entry.name)).map((entry) => entry.name).sort(naturalOrder);
  const wanted = subtitles.filter((name) => matches(name) && !namedInLanguage(name, req.toTag));
  const shownFolder = (await deps.shownPath(req.folder)) ?? path.basename(req.folder);
  const subfolderNote = subfolders > 0 ? `${subfolders} subfolder(s) were not opened; call once per subfolder to translate those too.` : undefined;

  const candidates: string[] = [];
  const unreadable: string[] = [];
  for (const name of wanted) {
    const file = path.join(req.folder, name);
    if (await deps.isFile(file) && await deps.canRead(file, req.folder, req.beside)) candidates.push(name);
    else unreadable.push(name);
  }
  if (candidates.length === 0) {
    throw new ToolError('no_matching_files', `No subtitle file in "${shownFolder}" matches${req.pattern.trim() ? ` "${req.pattern.trim()}"` : ''} (files already named for ${req.toTag} are left out). Tell the user what is there; do not guess another name.`, {
      subtitle_files: subtitles.length,
      examples: subtitles.slice(0, 5),
      subfolders,
      ...(unreadable.length > 0 ? { unreadable: unreadable.slice(0, 5) } : {}),
      kinds: SUBTITLE_EXTENSIONS.join(' '),
    });
  }

  const started = deps.now();
  let besideDir: string | undefined = req.beside ? req.folder : undefined;
  let fellBack: string | undefined;
  let begun = 0;
  const saved: Array<{ from: string; saved_as: string; where: OneSaved['where']; lines: number; translated: number }> = [];
  const savedWhere = new Set<OneSaved['where']>();
  const skippedExisting: string[] = [];
  const failed: Failed[] = [];
  const remaining: string[] = [];
  let stopped: Failed | undefined;

  for (const [index, name] of candidates.entries()) {
    req.signal.throwIfAborted();
    if (stopped || begun >= MAX_BATCH_FILES || deps.now() - started >= BATCH_BUDGET_MS) {
      remaining.push(...candidates.slice(index));
      break;
    }
    const target = translatedFileName(name, req.toTag, req.fromTag);
    if (await deps.outputExists(target, besideDir, req.folder)) {
      skippedExisting.push(name);
      continue;
    }
    begun += 1;
    try {
      const one = await req.translateOne(path.join(req.folder, name), target, besideDir);
      saved.push({ from: name, saved_as: one.saved_as, where: one.where, lines: one.lines, translated: one.translated });
      savedWhere.add(one.where);
      if (one.where === 'workspace' && besideDir) {
        besideDir = undefined;
        fellBack = one.why;
      }
    } catch (err) {
      req.signal.throwIfAborted();
      const entry: Failed = { file: name, error: err instanceof Error ? err.name : 'Error', message: err instanceof Error ? err.message : String(err) };
      if (entry.error === 'translate_failed') {
        stopped = entry;
        remaining.push(name);
      } else {
        failed.push(entry);
      }
    }
  }

  const mixed = savedWhere.size > 1;
  const body: Record<string, unknown> = {
    folder: shownFolder,
    saved_to: savedTo(savedWhere, req.beside),
    ...(fellBack ? { why: fellBack } : {}),
    translated_files: saved.map(({ where, ...entry }) => (mixed ? { ...entry, where: where === 'beside' ? 'beside the original' : WORKSPACE } : entry)),
    ...(skippedExisting.length > 0 ? { skipped_existing: skippedExisting } : {}),
    ...(failed.length > 0 ? { failed } : {}),
    ...(stopped ? { stopped_by: stopped } : {}),
    ...(remaining.length > 0 ? {
      remaining,
      next: stopped
        ? 'The translation service failed; tell the user and do not call again right away.'
        : 'Over the limit of one call. Call again with the same arguments to continue: finished files are skipped.',
    } : {}),
    ...(unreadable.length > 0 ? { unreadable } : {}),
    ...(subfolderNote ? { subfolders: subfolderNote } : {}),
    to: req.toTag,
  };
  if (saved.length === 0 && skippedExisting.length < candidates.length) {
    const first = stopped ?? failed[0];
    throw new ToolError(first?.error ?? 'batch_failed', `No file was translated. ${first?.message ?? ''}`.trim(), body);
  }
  return body;
}
