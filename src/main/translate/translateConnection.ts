import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { writeFileAtomic } from '../atomicWrite';
import { chatMediaDir } from '../chatMedia';
import { getOutputDir } from '../files';
import { agentReadPathFor, agentWorkspaceDir, denyReasonForFileTool, getAgentFileRoots, isWithinRoots } from '../flow/agent/agentSandbox';
import { reserveName } from '../flow/skills/savedDownloads';
import { connectInProcess, type InProcessConnection } from '../mcp/inProcessServer';
import { createTranslateMcpServer, type SavedSubtitle, type TranslateMcpDeps } from './translateMcpServer';
import { createTranslator, type Translator } from './translateService';

const WORKSPACE = 'the workspace folder (Downloads/Yobi)';

const FALLBACK_CODES: ReadonlySet<string> = new Set(['EACCES', 'EPERM', 'EROFS', 'ENOENT']);

const OWN_FOLDER_WHY = `the original is in a folder Yobi keeps for itself, so it was saved in ${WORKSPACE}`;
const unwritableWhy = (code: string): string => `the original's folder could not be written to (${code}), so it was saved in ${WORKSPACE}; tell the user where it is`;

async function writeReserved(dir: string, fileName: string, content: string): Promise<string> {
  const name = await reserveName(dir, fileName);
  const file = path.join(dir, name);
  try {
    await writeFileAtomic(file, content);
  } catch (err) {
    await fs.rm(file, { force: true }).catch(() => {});
    throw err;
  }
  return file;
}

async function inYobiFolder(dir: string): Promise<boolean> {
  return isWithinRoots(path.resolve(dir), [chatMediaDir(), await getOutputDir()]);
}

async function workspaceDirFor(batchFolder: string | undefined): Promise<string> {
  const workspace = await agentWorkspaceDir();
  if (!batchFolder) return workspace;
  const folder = path.resolve(batchFolder);
  const base = [workspace, os.homedir()].find((dir) => isWithinRoots(folder, [dir]));
  return path.join(workspace, (base ? path.relative(base, folder) : folder).replaceAll(':', ''));
}

async function saveInWorkspace(fileName: string, content: string, batchFolder?: string, why?: string): Promise<SavedSubtitle> {
  const dir = await workspaceDirFor(batchFolder);
  await fs.mkdir(dir, { recursive: true });
  const file = await writeReserved(dir, fileName, content);
  return { name: (await agentReadPathFor(file)) ?? path.basename(file), file, where: 'workspace', ...(why ? { why } : {}) };
}

async function saveOutput(fileName: string, content: string, besideDir?: string, batchFolder?: string): Promise<SavedSubtitle> {
  if (!besideDir) return saveInWorkspace(fileName, content, batchFolder);
  if (await inYobiFolder(besideDir)) return saveInWorkspace(fileName, content, batchFolder, OWN_FOLDER_WHY);
  const shown = await agentReadPathFor(path.join(besideDir, fileName));
  if (!shown) return saveInWorkspace(fileName, content, batchFolder, OWN_FOLDER_WHY);
  let file: string;
  try {
    file = await writeReserved(besideDir, fileName, content);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code ?? '';
    if (!FALLBACK_CODES.has(code)) throw err;
    return saveInWorkspace(fileName, content, batchFolder, unwritableWhy(code));
  }
  const slash = shown.lastIndexOf('/');
  const name = path.basename(file);
  return { name: slash < 0 ? name : `${shown.slice(0, slash)}/${name}`, file, where: 'beside' };
}

const taken = (dir: string, fileName: string): Promise<boolean> => fs.access(path.join(dir, fileName)).then(() => true, () => false);

const WRITE_CHECK_TTL_MS = 60_000;
const writeChecks = new Map<string, { at: number; writable: Promise<boolean> }>();
let writeCheckSeq = 0;

export function forgetFolderWriteChecks(): void {
  writeChecks.clear();
}

function folderWritable(dir: string): Promise<boolean> {
  const key = process.platform === 'win32' ? path.resolve(dir).toLowerCase() : path.resolve(dir);
  const known = writeChecks.get(key);
  if (known && Date.now() - known.at < WRITE_CHECK_TTL_MS) return known.writable;
  const probe = path.join(dir, `.yobi-write-check-${process.pid}-${++writeCheckSeq}`);
  const writable = writeFileAtomic(probe, '').then(
    async () => { await fs.rm(probe, { force: true }).catch(() => {}); return true; },
    (err: NodeJS.ErrnoException) => (FALLBACK_CODES.has(err.code ?? '') ? false : Promise.reject(err)),
  );
  writeChecks.set(key, { at: Date.now(), writable });
  writable.catch(() => writeChecks.delete(key));
  return writable;
}

async function outputExists(fileName: string, besideDir?: string, batchFolder?: string): Promise<boolean> {
  if (besideDir && !(await inYobiFolder(besideDir)) && await folderWritable(besideDir)) return taken(besideDir, fileName);
  return taken(await workspaceDirFor(batchFolder), fileName);
}

function samePath(a: string, b: string): boolean {
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

async function canRead(file: string, folder: string, readAnywhere: boolean): Promise<boolean> {
  try {
    if (await denyReasonForFileTool('file_read', { path: file }, await getAgentFileRoots(), readAnywhere)) return false;
    const [realFile, realFolder] = await Promise.all([fs.realpath(file), fs.realpath(folder)]);
    return samePath(path.dirname(realFile), realFolder);
  } catch {
    return false;
  }
}

export function translateDeps(translate: Translator): TranslateMcpDeps {
  return {
    translate,
    fileSize: async (file) => (await fs.stat(file)).size,
    readFile: (file) => fs.readFile(file),
    isFolder: (target) => fs.stat(target).then((stat) => stat.isDirectory(), () => false),
    saveOutput,
    listFolder: async (dir) => (await fs.readdir(dir, { withFileTypes: true })).map((entry) => ({ name: entry.name, isDirectory: entry.isDirectory() })),
    isFile: (file) => fs.stat(file).then((stat) => stat.isFile(), () => false),
    canRead,
    outputExists,
    shownPath: agentReadPathFor,
    now: Date.now,
  };
}

export async function connectTranslateMcp(clientName: string, clientVersion: string): Promise<InProcessConnection> {
  const server = createTranslateMcpServer(translateDeps(createTranslator({ fetchFn: (url, init) => fetch(url, init) })));
  return connectInProcess(server, clientName, clientVersion);
}
