import { existsSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { app } from 'electron';
import type { SkillType } from '../../../shared/types';
import { getOutputDir } from '../../files';
import { yobiDownloadsDir } from '../../downloadsCache';
import { expandHome, resolveWritePath } from '../skills/fileOps';
import { sensitivePathReason } from './sensitivePaths';
import { withTypographyFallback } from './agentPathTypography';
import { chatMediaDir } from '../../chatMedia';

/*
 * The agent's workspace is Downloads/Yobi, the one folder every file Yobi downloads lands in: what
 * `file_write` writes, where `shell` starts, what `translate_subtitle`, the Office connector and
 * `export_file` make, so one request's files are in one place. The app's output folder keeps the
 * conversations and stays readable, so a file an older run made there is still found.
 */

/** The one name every prompt, brief and refusal uses for the workspace. */
export const WORKSPACE_FOLDER = 'the workspace folder (Downloads/Yobi)';

/** Downloads/Yobi, or '' when the Downloads folder cannot be read (no path, no workspace). */
function workspacePath(): string {
  try {
    return yobiDownloadsDir();
  } catch {
    return '';
  }
}

interface ReadFolder {
  /** How the agent writes the folder at the start of a relative path. */
  name: string;
  dir: () => string;
}

/**
 * The folders the agent may read besides its workspace, keyed by the lower-case name a
 * relative path starts with. `chat-media` holds the pictures the chat shows (one a provider drew, a
 * pasted post's photos): the agent's conversation history names them that way.
 */
const userFolder = (key: 'documents' | 'downloads' | 'desktop') => (): string => app.getPath(key);

const READ_FOLDERS: Readonly<Record<string, ReadFolder>> = {
  documents: { name: 'Documents', dir: userFolder('documents') },
  downloads: { name: 'Downloads', dir: userFolder('downloads') },
  desktop: { name: 'Desktop', dir: userFolder('desktop') },
  'chat-media': { name: 'chat-media', dir: chatMediaDir },
};

function folderDir(folder: ReadFolder): string | null {
  try {
    return folder.dir() || null;
  } catch {
    return null;
  }
}

/** A relative path that starts with a folder the agent knows by name, resolved in it; else null. */
function inNamedFolder(relative: string): string | null {
  const [head, ...rest] = relative.split(/[\\/]+/);
  const folder = READ_FOLDERS[head.toLowerCase()];
  const dir = folder ? folderDir(folder) : null;
  return dir ? path.join(dir, ...rest) : null;
}

/**
 * Where the agent's read tools look for a path. The tool docs promise `Documents/notes.txt`, so a
 * relative path that starts with one of the folders the agent may read means that folder — not a
 * folder of that name inside the workspace. Any other relative path is in the workspace, or — when
 * only the output folder has it — the file an older run made there. The sandbox check, the read
 * itself and the mail attachment guard all go through here, so they always agree on the file.
 */
export async function resolveAgentReadPath(raw: string): Promise<string> {
  const expanded = expandHome(raw.trim());
  if (path.isAbsolute(expanded)) return withTypographyFallback(expanded);
  const named = inNamedFolder(expanded);
  if (named) return withTypographyFallback(named);
  const workspace = withTypographyFallback(path.join(workspacePath() || await getOutputDir(), expanded));
  if (existsSync(workspace)) return workspace;
  const older = withTypographyFallback(path.join(await getOutputDir(), expanded));
  return existsSync(older) ? older : workspace;
}

/**
 * Where `file_write` writes, resolved the way the read tools name files, so a path an observation
 * gave (`notes.md`, `Downloads/Yobi/notes.md`) is the same file both ways: a relative "folder" or
 * "filename" lands in the workspace, one that starts with a named folder in that folder (refused
 * unless it is inside the workspace), an absolute one stays as given for the sandbox to judge.
 */
export async function resolveAgentWritePath(folderRaw: string, filenameRaw: string): Promise<string> {
  const workspace = workspacePath() || await getOutputDir();
  const folder = expandHome(folderRaw.trim());
  const filename = filenameRaw.trim();
  if (folder) {
    const base = path.isAbsolute(folder) ? folder : inNamedFolder(folder) ?? path.join(workspace, folder);
    return resolveWritePath(base, filename);
  }
  const expanded = expandHome(filename);
  const named = expanded && !path.isAbsolute(expanded) ? inNamedFolder(expanded) : null;
  if (named) return resolveWritePath(path.dirname(named), path.basename(named));
  return resolveWritePath(workspace, filename);
}

/** The config `file_write` runs with: the folder and name the sandbox checked, resolved once. */
export async function withAgentWritePath(config: Record<string, string>): Promise<Record<string, string>> {
  const target = await resolveAgentWritePath(config.folder ?? '', config.filename ?? '');
  return { ...config, folder: path.dirname(target), filename: path.basename(target) };
}

/**
 * Every folder the agent knows by name, as the model writes it (`Documents`, `chat-media`, `.` for
 * the workspace and for the older output folder), with where it really is: what turns an absolute
 * path back into those names.
 */
export async function agentNamedFolders(): Promise<Array<{ dir: string; name: string }>> {
  const named = Object.values(READ_FOLDERS).flatMap((folder) => {
    const dir = folderDir(folder);
    return dir ? [{ dir, name: folder.name }] : [];
  });
  const workspace = workspacePath();
  return [...(workspace ? [{ dir: workspace, name: '.' }] : []), ...named, { dir: await getOutputDir(), name: '.' }];
}

function inside(dir: string, file: string): string | null {
  const rel = path.relative(path.resolve(dir), path.resolve(file));
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return rel.split(path.sep).join('/');
}

/**
 * How the agent is told about a file on this computer: the relative path `resolveAgentReadPath`
 * maps back to that file (`clip.zh-TW.srt` in the workspace, `chat-media/x.png`, `Documents/q3.md`,
 * `reports/q3.md` an older run left in the output folder) — never the absolute path, which would
 * carry the account name to a third-party web UI. A file outside every folder the agent may read is
 * null: naming it would only earn a denial.
 */
export async function agentReadPathFor(file: string): Promise<string | null> {
  const workspace = workspacePath();
  const own = workspace ? inside(workspace, file) : null;
  // `Documents/x` in the workspace would be read from the user's Documents: named below instead.
  if (own && !READ_FOLDERS[own.split('/')[0].toLowerCase()]) return own;
  for (const folder of Object.values(READ_FOLDERS)) {
    const dir = folderDir(folder);
    const rel = dir ? inside(dir, file) : null;
    if (rel) return `${folder.name}/${rel}`;
  }
  const rel = inside(await getOutputDir(), file);
  if (!rel || READ_FOLDERS[rel.split('/')[0].toLowerCase()]) return null;
  // A workspace file of the same name is what that path reads now.
  if (workspace && existsSync(path.join(workspace, ...rel.split('/')))) return null;
  return rel;
}

/** The config a read tool runs with: its path already resolved, exactly as the sandbox checked it. */
export async function withAgentReadPath(
  tool: SkillType,
  config: Record<string, string>,
): Promise<Record<string, string>> {
  const field = tool === 'file_read' ? 'path' : tool === 'file_list' ? 'directory' : undefined;
  const raw = field ? (config[field] ?? '').trim() : '';
  if (!field || !raw) return config;
  return { ...config, [field]: await resolveAgentReadPath(raw) };
}

export async function getAgentFileRoots(): Promise<string[]> {
  const roots: string[] = [await agentWorkspaceDir(), await getOutputDir()];
  for (const folder of Object.values(READ_FOLDERS)) {
    const dir = folderDir(folder);
    if (dir) roots.push(dir);
  }
  return roots;
}

/**
 * Writes are confined to the workspace (Downloads/Yobi), narrower than the read roots: Documents
 * holds auto-run files (e.g. the PowerShell profile), so writing there would bypass the shell
 * confirmation. That confinement is why `file_write` needs no per-call confirmation.
 */
export async function getAgentWriteRoots(): Promise<string[]> {
  return [await agentWorkspaceDir()];
}

export function isWithinRoots(resolvedAbs: string, roots: string[]): boolean {
  const target = path.resolve(resolvedAbs);
  return roots.some((root) => {
    const rel = path.relative(path.resolve(root), target);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  });
}

/**
 * Network (UNC) paths are refused before touching the filesystem: realpath can block on the SMB
 * timeout per segment, and nothing on a share is inside a local root.
 */
function isNonLocal(target: string): boolean {
  const abs = path.resolve(target);
  return abs.startsWith('\\\\') || abs.startsWith('//');
}

/**
 * Containment compares realpaths so a junction or symlink inside a root cannot reach outside it.
 * A write target may not exist yet, so the deepest existing ancestor is resolved and the tail
 * re-attached.
 */
async function resolveReal(target: string): Promise<string> {
  const abs = path.resolve(target);
  let head = abs;
  const tail: string[] = [];
  for (;;) {
    try {
      const real = await fs.realpath(head);
      return tail.length > 0 ? path.join(real, ...tail.reverse()) : real;
    } catch {
      const parent = path.dirname(head);
      if (parent === head) return abs;
      tail.push(path.basename(head));
      head = parent;
    }
  }
}

/** Containment as the file tools check it: realpaths on both sides, never a network path. */
export async function isWithinRootsReal(target: string, roots: readonly string[]): Promise<boolean> {
  if (isNonLocal(target)) return false;
  const realTarget = await resolveReal(target);
  const realRoots = await Promise.all(roots.map((root) => resolveReal(root)));
  return isWithinRoots(realTarget, realRoots);
}

/**
 * Where the agent's own path resolution starts, and the cwd every `shell` command is pinned to:
 * Downloads/Yobi, made when missing. A relative path in a command therefore lands in the same folder
 * `file_write` would use. Never the process cwd.
 */
export async function agentWorkspaceDir(): Promise<string> {
  const dir = workspacePath() || await getOutputDir();
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

/**
 * The final on-disk path a tool would touch, resolved exactly as the executor does: an absolute
 * `filename` makes `resolveWritePath` drop `folder`, and its `..` filter never sees `folder`, so
 * checking `folder` alone is not enough.
 */
async function targetPathForTool(
  tool: SkillType,
  config: Record<string, string>,
): Promise<string | undefined> {
  if (tool === 'file_read') {
    const raw = (config.path ?? '').trim();
    return raw ? resolveAgentReadPath(raw) : undefined;
  }
  if (tool === 'file_list') {
    const raw = (config.directory ?? '').trim();
    return raw ? resolveAgentReadPath(raw) : undefined;
  }
  if (tool === 'file_write') {
    // No early-out on a blank field: blank `folder` + blank `filename` is a legitimate call that
    // still has to be checked, because `resolveWritePath` picks the destination itself.
    return resolveAgentWritePath(config.folder ?? '', config.filename ?? '');
  }
  return undefined;
}

const READ_DENIAL = `access denied: "%s" is outside the folders this agent may read (${WORKSPACE_FOLDER}, Documents, Downloads, Desktop, and chat-media for the chat's pictures). Do not retry it or a variation of it — ask the user to place the file in one of those folders, or use another tool.`;
const WRITE_DENIAL = `access denied: this would write to "%s". You may only write inside ${WORKSPACE_FOLDER} — you can READ from Documents, Downloads and Desktop, but not write there. Do not retry it or a variation of it: leave "folder" blank to write to the workspace folder, and tell the user the path so they can move the file where they want it.`;

export async function denyReasonForFileTool(
  tool: SkillType,
  config: Record<string, string>,
  roots: string[],
): Promise<string | null> {
  const resolved = await targetPathForTool(tool, config);
  if (resolved === undefined) return null;

  const write = tool === 'file_write';
  const template = write ? WRITE_DENIAL : READ_DENIAL;
  // What the MODEL asked for, never the resolved absolute path: the observation is sent verbatim
  // to a third-party web UI, and a resolved Windows path carries the account name with it.
  const asked = write
    ? [config.folder, config.filename].map((part) => (part ?? '').trim()).filter(Boolean).join(' / ')
    : (config.path ?? config.directory ?? '').trim();
  const shown = asked || '(the default location)';
  const deny = (): string => template.replace('%s', shown);

  if (isNonLocal(resolved)) return deny();

  // Deny is checked before allow: a credential inside an allowed folder (`Desktop/id_rsa`) stays
  // refused, and widening the allow list never opens a deny.
  const sensitive = sensitivePathReason(resolved, roots);
  if (sensitive) {
    return `access denied: ${sensitive}. Do not retry it or a variation of it — tell the user what you needed and let them handle it themselves.`;
  }

  // A write is confined to `getAgentWriteRoots()`, which is narrower than what may be read.
  const effectiveRoots = write ? await getAgentWriteRoots() : roots;
  const realTarget = await resolveReal(resolved);
  const realRoots = await Promise.all(effectiveRoots.map((root) => resolveReal(root)));
  return isWithinRoots(realTarget, realRoots) ? null : deny();
}
