import { existsSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { app } from 'electron';
import type { SkillType } from '../../../shared/types';
import { getOutputDir } from '../../files';
import { yobiDownloadsDir } from '../../downloadsCache';
import { resolveWritePath } from '../skills/fileOps';
import { sensitivePathReason } from './sensitivePaths';
import { withTypographyFallback } from './agentPathTypography';
import { chatMediaDir } from '../../chatMedia';
import { isRemoteDrive } from './localVolumes';
import { appPrivateDirs, driveRelativeReason, expandAgentPath, unexpandedVariableReason } from './readScope';
import { isNonLocal, isWithinRoots, resolveReal } from './rootContainment';

export { isWithinRoots, isWithinRootsReal } from './rootContainment';

export const WORKSPACE_FOLDER = 'the workspace folder (Downloads/Yobi)';

function workspacePath(): string {
  try {
    return yobiDownloadsDir();
  } catch {
    return '';
  }
}

interface ReadFolder {
  name: string;
  dir: () => string;
}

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

function inNamedFolder(relative: string): string | null {
  const [head, ...rest] = relative.split(/[\\/]+/);
  const folder = READ_FOLDERS[head.toLowerCase()];
  const dir = folder ? folderDir(folder) : null;
  return dir ? path.join(dir, ...rest) : null;
}

export async function resolveAgentReadPath(raw: string): Promise<string> {
  const expanded = expandAgentPath(raw);
  if (path.isAbsolute(expanded)) return (await isRemoteDrive(expanded)) ? expanded : withTypographyFallback(expanded);
  const named = inNamedFolder(expanded);
  if (named) return (await isRemoteDrive(named)) ? named : withTypographyFallback(named);
  const workspace = withTypographyFallback(path.join(workspacePath() || await getOutputDir(), expanded));
  if (existsSync(workspace)) return workspace;
  const older = withTypographyFallback(path.join(await getOutputDir(), expanded));
  return existsSync(older) ? older : workspace;
}

export async function resolveAgentWritePath(folderRaw: string, filenameRaw: string): Promise<string> {
  const workspace = workspacePath() || await getOutputDir();
  const folder = expandAgentPath(folderRaw);
  const filename = filenameRaw.trim();
  if (folder) {
    const base = path.isAbsolute(folder) ? folder : inNamedFolder(folder) ?? path.join(workspace, folder);
    return resolveWritePath(base, filename);
  }
  const expanded = expandAgentPath(filename);
  const named = expanded && !path.isAbsolute(expanded) ? inNamedFolder(expanded) : null;
  if (named) return resolveWritePath(path.dirname(named), path.basename(named));
  return resolveWritePath(workspace, filename);
}

export async function withAgentWritePath(config: Record<string, string>): Promise<Record<string, string>> {
  const target = await resolveAgentWritePath(config.folder ?? '', config.filename ?? '');
  return { ...config, folder: path.dirname(target), filename: path.basename(target) };
}

export async function agentNamedFolders(): Promise<Array<{ dir: string; name: string }>> {
  const named = Object.values(READ_FOLDERS).flatMap((folder) => {
    const dir = folderDir(folder);
    return dir ? [{ dir, name: folder.name }] : [];
  });
  const workspace = workspacePath();
  return [
    ...(workspace ? [{ dir: workspace, name: '.' }] : []), ...named, { dir: await getOutputDir(), name: '.' },
    { dir: os.homedir(), name: '~' },
  ];
}

function inside(dir: string, file: string): string | null {
  const rel = path.relative(path.resolve(dir), path.resolve(file));
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return rel.split(path.sep).join('/');
}

export async function agentReadPathFor(file: string): Promise<string | null> {
  const workspace = workspacePath();
  const own = workspace ? inside(workspace, file) : null;
  if (own && !READ_FOLDERS[own.split('/')[0].toLowerCase()]) return own;
  for (const folder of Object.values(READ_FOLDERS)) {
    const dir = folderDir(folder);
    const rel = dir ? inside(dir, file) : null;
    if (rel) return `${folder.name}/${rel}`;
  }
  const rel = inside(await getOutputDir(), file);
  const shadowed = rel !== null && workspace !== '' && existsSync(path.join(workspace, ...rel.split('/')));
  if (rel && !READ_FOLDERS[rel.split('/')[0].toLowerCase()] && !shadowed) return rel;
  if (sensitivePathReason(file, await getAgentFileRoots(), appPrivateDirs())) return null;
  const home = inside(os.homedir(), file);
  if (home) return `~/${home}`;
  return path.resolve(file).split(path.sep).join('/');
}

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

export async function getAgentWriteRoots(): Promise<string[]> {
  return [await agentWorkspaceDir()];
}

export async function agentWorkspaceDir(): Promise<string> {
  const dir = workspacePath() || await getOutputDir();
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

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
    return resolveAgentWritePath(config.folder ?? '', config.filename ?? '');
  }
  return undefined;
}

const READ_DENIAL = `access denied: "%s" is outside the folders this agent may read (${WORKSPACE_FOLDER}, Documents, Downloads, Desktop, and chat-media for the chat's pictures). Do not retry it or a variation of it — ask the user to place the file in one of those folders, or use another tool.`;
const WRITE_DENIAL = `access denied: this would write to "%s". You may only write inside ${WORKSPACE_FOLDER}; other folders can be read, not written. Do not retry it or a variation of it: leave "folder" blank to write to the workspace folder, and tell the user the path so they can move the file where they want it.`;
const NETWORK_DENIAL = `access denied: "%s" is not on this computer's own drives (a network or unreachable path). Do not retry it or a variation of it — ask the user to copy the file into ${WORKSPACE_FOLDER}, or use another tool.`;
const SENSITIVE_DENIAL = (reason: string): string =>
  `access denied: ${reason}. Do not retry it or a variation of it — tell the user what you needed and let them handle it themselves.`;

export async function denyReasonForFileTool(
  tool: SkillType,
  config: Record<string, string>,
  roots: string[],
  readAnywhere = false,
): Promise<string | null> {
  const write = tool === 'file_write';
  const rawFields = write ? [config.folder, config.filename] : tool === 'file_list' ? [config.directory] : tool === 'file_read' ? [config.path] : [];
  const spelling = rawFields.map((raw) => (raw ? driveRelativeReason(raw) ?? unexpandedVariableReason(raw) : null)).find((reason) => reason !== null);
  if (spelling) return spelling;
  const resolved = await targetPathForTool(tool, config);
  if (resolved === undefined) return null;

  const anywhere = readAnywhere && !write;
  const template = write ? WRITE_DENIAL : READ_DENIAL;
  const asked = write
    ? [config.folder, config.filename].map((part) => (part ?? '').trim()).filter(Boolean).join(' / ')
    : (config.path ?? config.directory ?? '').trim();
  const shown = asked || '(the default location)';
  const deny = (): string => template.replace('%s', shown);
  const offDisk = (): string => (anywhere ? NETWORK_DENIAL.replace('%s', shown) : deny());

  if (isNonLocal(resolved)) return offDisk();
  const realNamed = await Promise.all(roots.map((root) => resolveReal(root)));
  const underNamed = isWithinRoots(resolved, roots) || isWithinRoots(resolved, realNamed);
  if (!underNamed && await isRemoteDrive(resolved)) return offDisk();

  const appPrivate = appPrivateDirs();
  const sensitive = sensitivePathReason(resolved, roots, appPrivate);
  if (sensitive) return SENSITIVE_DENIAL(sensitive);

  const realRoots = write ? await Promise.all((await getAgentWriteRoots()).map((root) => resolveReal(root))) : realNamed;
  const realTarget = await resolveReal(resolved);
  if (isNonLocal(realTarget) && !isWithinRoots(realTarget, realRoots)) return offDisk();
  if (realTarget !== resolved) {
    const realPrivate = await Promise.all(appPrivate.map((dir) => resolveReal(dir)));
    const sensitiveReal = sensitivePathReason(realTarget, [...realNamed, ...realRoots], [...appPrivate, ...realPrivate]);
    if (sensitiveReal) return SENSITIVE_DENIAL(sensitiveReal);
  }
  if (anywhere) return null;
  return isWithinRoots(realTarget, realRoots) ? null : deny();
}
