import * as fs from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { once } from 'node:events';
import * as os from 'node:os';
import * as path from 'node:path';
import { recordDownloads, yobiDownloadsDir } from '../../downloadsCache';
import { getOutputDir } from '../../files';
import { sendLog } from '../../helpers';
import { ensureHttpScheme } from '../../urlParser';
import { FlowUserError } from '../userError';
import { PROGRAM_SNIFF_BYTES, isRunnableName, looksLikeProgram } from '../../executableFiles';
import { parseNumberField } from './numberField';
import { isPdfFile, readPdfText } from './pdfText';
import { expandHome } from '../../homePath';
import { PrivateAddressRefusedError, fetchInRunScope } from '../../net/publicWebScope';

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function dateToken(d: Date): string {
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
}

function timeToken(d: Date): string {
  return `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function randToken(): string {
  return Math.random().toString(36).slice(2, 8);
}

export function expandFilenameTokens(name: string): string {
  const d = new Date();
  return name
    .replace(/\{datetime\}/g, `${dateToken(d)}-${timeToken(d)}`)
    .replace(/\{date\}/g, dateToken(d))
    .replace(/\{time\}/g, timeToken(d))
    .replace(/\{rand\}/g, randToken());
}

function autoFileName(): string {
  const d = new Date();
  return `file-${dateToken(d)}-${timeToken(d)}-${randToken()}.txt`;
}

function ensureTxtExt(name: string): string {
  return path.extname(name) ? name : `${name}.txt`;
}

export { expandHome };

export async function resolveUserPath(raw: string): Promise<string> {
  const expanded = expandHome(raw);
  return path.isAbsolute(expanded) ? expanded : path.join(await getOutputDir(), expanded);
}

export { yobiDownloadsDir };

export function downloadsFolder(raw: string | undefined): string {
  const given = expandHome((raw ?? '').trim());
  return path.isAbsolute(given) ? given : path.join(yobiDownloadsDir(), given);
}

export async function resolveWritePath(folderRaw: string, filenameRaw: string): Promise<string> {
  const expanded = filenameRaw ? expandFilenameTokens(filenameRaw) : autoFileName();
  if (path.isAbsolute(expanded)) {
    const base = sanitizeDownloadName(path.basename(expanded)) || autoFileName();
    return path.join(path.dirname(expanded), ensureTxtExt(base));
  }
  const segments = expanded
    .split(/[\\/]+/)
    .filter((s) => s && s !== '.' && s !== '..')
    .map((s) => sanitizeDownloadName(s))
    .filter(Boolean);
  const relative = segments.length > 0 ? ensureTxtExt(segments.join(path.sep)) : autoFileName();
  const dir = folderRaw ? await resolveUserPath(folderRaw) : await getOutputDir();
  return path.join(dir, relative);
}

async function freeSiblingPath(resolved: string): Promise<string> {
  const dir = path.dirname(resolved);
  const ext = path.extname(resolved);
  const stem = path.basename(resolved, ext);
  for (let n = 2; n <= 1_000; n++) {
    const candidate = path.join(dir, `${stem}-${n}${ext}`);
    try {
      await fs.access(candidate);
    } catch {
      return candidate;
    }
  }
  throw new Error(`too many files named like ${path.basename(resolved)}`);
}

export async function execFileWrite(config: Record<string, string>): Promise<string> {
  const content = config.content ?? '';
  let resolved = '';
  try {
    resolved = await resolveWritePath((config.folder ?? '').trim(), (config.filename ?? '').trim());
    await fs.mkdir(path.dirname(resolved), { recursive: true });
    if (config.noClobber === 'true') {
      try {
        await fs.access(resolved);
        resolved = await freeSiblingPath(resolved);
      } catch {
      }
    }
    await fs.writeFile(resolved, content, 'utf-8');
    sendLog(`📝 [Flow] File written: ${resolved}`);
    return resolved;
  } catch (err) {
    throw fileStepError('file_write', 'write', err, resolved || (config.filename ?? '').trim());
  }
}

type FileAction = 'read' | 'list' | 'delete' | 'write';

const FILE_ERROR_KEYS: Record<FileAction, Partial<Record<string, string>>> = {
  read: { ENOENT: 'flow.error.fileReadMissing', EACCES: 'flow.error.fileReadDenied', EPERM: 'flow.error.fileReadDenied', EISDIR: 'flow.error.fileReadFolder' },
  list: { ENOENT: 'flow.error.folderMissing', ENOTDIR: 'flow.error.folderMissing', EACCES: 'flow.error.folderDenied', EPERM: 'flow.error.folderDenied' },
  delete: {
    EISDIR: 'flow.error.fileDeleteFolder', ERR_FS_EISDIR: 'flow.error.fileDeleteFolder',
    EACCES: 'flow.error.fileDeleteDenied', EPERM: 'flow.error.fileDeleteDenied', EBUSY: 'flow.error.fileDeleteDenied',
  },
  write: {
    EACCES: 'flow.error.fileWriteFailed', EPERM: 'flow.error.fileWriteFailed', EBUSY: 'flow.error.fileWriteFailed',
    ENOSPC: 'flow.error.fileWriteFailed', EROFS: 'flow.error.fileWriteFailed', EISDIR: 'flow.error.fileWriteFailed',
  },
};

function fileStepError(skill: string, action: FileAction, err: unknown, target: string): Error {
  const message = `${skill}: ${err instanceof Error ? err.message : String(err)}`;
  const code = (err as NodeJS.ErrnoException | null)?.code;
  const key = code ? FILE_ERROR_KEYS[action][code] : undefined;
  return key ? new FlowUserError(key, { path: target }, message) : new Error(message);
}

function requiredFilePath(skill: 'file_read' | 'file_delete'): FlowUserError {
  return new FlowUserError('flow.error.requiredFilePath', {}, `${skill}: no file path`);
}

export async function execFileRead(config: Record<string, string>): Promise<string> {
  const filePath = (config.path ?? '').trim();
  if (!filePath) throw requiredFilePath('file_read');
  let resolved = filePath;
  try {
    resolved = await resolveUserPath(filePath);
    const office = await import('../../office/officeDocumentText');
    if (office.isOfficeTextFile(resolved)) {
      const text = await office.readOfficeText(resolved);
      sendLog(`📖 [Flow] File read: ${resolved} (Office, ${text.length} chars)`);
      return text;
    }
    const bytes = await fs.readFile(resolved);
    const pdf = isPdfFile(resolved, bytes);
    const content = pdf ? await readPdfText(bytes, path.basename(resolved)) : bytes.toString('utf-8');
    sendLog(`📖 [Flow] File read: ${resolved} (${pdf ? 'PDF, ' : ''}${content.length} chars)`);
    return content;
  } catch (err) {
    if (err instanceof FlowUserError) throw err;
    throw fileStepError('file_read', 'read', err, resolved);
  }
}

export const FILE_LIST_DETAIL_CHARS = 12_000;

interface DetailedEntry {
  title: string;
  link: string;
  type: 'folder' | 'file';
  size?: number;
  modified: string;
  project?: 'git';
}

async function isGitRepository(dir: string): Promise<boolean> {
  return fs.access(path.join(dir, '.git')).then(() => true, () => false);
}

async function enclosingRepository(dir: string): Promise<string | null> {
  const home = path.resolve(os.homedir()).toLowerCase();
  for (let current = path.resolve(dir); ; current = path.dirname(current)) {
    if (current.toLowerCase() === home) return null;
    if (await isGitRepository(current)) return current;
    if (path.dirname(current) === current) return null;
  }
}

function localMinute(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function listDetailed(resolved: string): Promise<string> {
  const names = (await fs.readdir(resolved)).filter((name) => !name.startsWith('.') && name.toLowerCase() !== 'desktop.ini');
  const stated = await Promise.all(names.map(async (name): Promise<DetailedEntry | null> => {
    const link = path.join(resolved, name);
    try {
      const stat = await fs.stat(link);
      const modified = localMinute(stat.mtime);
      if (!stat.isDirectory()) return { title: name, link, type: 'file', size: stat.size, modified };
      return (await isGitRepository(link))
        ? { title: name, link, type: 'folder', modified, project: 'git' }
        : { title: name, link, type: 'folder', modified };
    } catch {
      return null;
    }
  }));
  const entries = stated.filter((entry): entry is DetailedEntry => entry !== null);
  const byName = (a: DetailedEntry, b: DetailedEntry): number => a.title.localeCompare(b.title);
  const folders = entries.filter((entry) => entry.type === 'folder').sort(byName);
  const files = entries.filter((entry) => entry.type === 'file').sort(byName);
  const ordered = [...folders, ...files];
  const repository = await enclosingRepository(resolved);
  const shown: (DetailedEntry | { omitted: number } | { insideProject: string })[] = repository ? [{ insideProject: repository }] : [];
  let chars = 2 + shown.reduce((sum, item) => sum + JSON.stringify(item).length + 1, 0);
  for (const entry of ordered) {
    chars += JSON.stringify(entry).length + 1;
    if (chars > FILE_LIST_DETAIL_CHARS) break;
    shown.push(entry);
  }
  const listed = shown.length - (repository ? 1 : 0);
  if (listed < ordered.length) shown.push({ omitted: ordered.length - listed });
  sendLog(`📁 [Flow] Listed ${files.length} files and ${folders.length} folders in: ${resolved}`);
  return JSON.stringify(shown);
}

export async function execFileList(config: Record<string, string>): Promise<string> {
  const dir = (config.directory ?? '').trim();
  if (!dir) throw new FlowUserError('flow.error.requiredFolder', {}, 'file_list: no folder to list');
  let resolved = dir;
  try {
    resolved = await resolveUserPath(dir);
    if (config.detail === 'true') return await listDetailed(resolved);
    const entries = await fs.readdir(resolved, { withFileTypes: true });
    const items = entries
      .filter((entry) => entry.isFile())
      .map((entry) => ({ title: entry.name, link: path.join(resolved, entry.name) }));
    sendLog(`📁 [Flow] Listed ${items.length} files in: ${resolved}`);
    return JSON.stringify(items);
  } catch (err) {
    throw fileStepError('file_list', 'list', err, resolved);
  }
}

export async function execFileDelete(config: Record<string, string>): Promise<string> {
  const target = (config.path ?? '').trim();
  if (!target) throw requiredFilePath('file_delete');
  let resolved = target;
  try {
    resolved = await resolveUserPath(target);
    await fs.rm(resolved, { force: true });
    sendLog(`🗑️ [Flow] File deleted: ${resolved}`);
    return '';
  } catch (err) {
    throw fileStepError('file_delete', 'delete', err, resolved);
  }
}

const MIME_EXT: Record<string, string> = {
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/svg+xml': '.svg',
  'application/pdf': '.pdf', 'application/zip': '.zip', 'application/json': '.json', 'application/xml': '.xml',
  'text/plain': '.txt', 'text/csv': '.csv', 'text/html': '.html', 'text/markdown': '.md',
  'video/mp4': '.mp4', 'audio/mpeg': '.mp3',
};

export function deriveDownloadExt(finalUrl: string, contentType: string): string {
  const mime = contentType.split(';')[0].trim().toLowerCase();
  if (MIME_EXT[mime]) return MIME_EXT[mime];
  try {
    const urlExt = path.extname(new URL(finalUrl).pathname);
    if (urlExt && urlExt.length <= 6) return urlExt;
  } catch {
  }
  return '.bin';
}

export function sanitizeDownloadName(name: string): string {
  return path.basename(name)
    .replace(/[\u0000-\u001F\u007F\p{Cf}]/gu, '')
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/^\.+/, '')
    .replace(/[.\s]+$/, '')
    .trim();
}

function refuseRunnable(name: string): FlowUserError {
  return new FlowUserError(
    'flow.error.downloadRunnable',
    { name },
    `file_download: Yobi does not download programs, scripts, archives or disk images (${name})`,
  );
}

const DEFAULT_MAX_DOWNLOAD_MB = 100;

export function resolveMaxSizeMb(raw: string | undefined): number {
  const n = parseNumberField(raw);
  return n !== null && n >= 0 ? n : DEFAULT_MAX_DOWNLOAD_MB;
}

function maxDownloadBytes(maxSizeMb: number): number {
  return Math.max(1, Math.floor(maxSizeMb * 1024 * 1024));
}

function downloadTooLarge(maxSizeMb: number): FlowUserError {
  return new FlowUserError('flow.error.downloadTooLarge', { max: String(maxSizeMb) }, `file_download: file exceeds max size ${maxSizeMb} MB`);
}

function autoDownloadName(ext: string): string {
  const d = new Date();
  return `file-${dateToken(d)}-${timeToken(d)}-${randToken()}${ext}`;
}

export async function execFileDownload(config: Record<string, string>, timeoutMs: number): Promise<string> {
  const url = ensureHttpScheme((config.url ?? '').trim());
  if (!url) throw new FlowUserError('flow.error.requiredDownloadUrl', {}, 'file_download: no URL to download');
  if (!/^https:\/\//i.test(url)) {
    throw new FlowUserError(
      'flow.error.httpsUrlOnly',
      { url },
      `file_download: only https:// URLs are allowed (got "${url}")`,
    );
  }

  const maxSizeMb = resolveMaxSizeMb(config.maxSizeMb);
  const unlimited = maxSizeMb === 0;
  const maxBytes = unlimited ? 0 : maxDownloadBytes(maxSizeMb);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1_000, timeoutMs));
  let partPath = '';
  try {
    const res = await fetchInRunScope(url, { signal: controller.signal, redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
    if (!res.body) throw new Error('empty response body');
    const contentType = res.headers.get('content-type') ?? '';
    const declaredLen = Number(res.headers.get('content-length') ?? '');
    if (!unlimited && Number.isFinite(declaredLen) && declaredLen > maxBytes) throw downloadTooLarge(maxSizeMb);
    const finalUrl = res.url || url;

    const requested = (config.filename ?? '').trim();
    let baseName = requested ? sanitizeDownloadName(expandFilenameTokens(requested)) : '';
    if (baseName && !path.extname(baseName)) baseName += deriveDownloadExt(finalUrl, contentType);
    if (!baseName) baseName = autoDownloadName(deriveDownloadExt(finalUrl, contentType));
    if (isRunnableName(baseName)) {
      await res.body.cancel().catch(() => {});
      throw refuseRunnable(baseName);
    }

    const dir = downloadsFolder(config.folder);
    await fs.mkdir(dir, { recursive: true });
    const resolved = path.join(dir, baseName);
    partPath = `${resolved}.part`;

    const out = createWriteStream(partPath);
    let bytes = 0;
    const head: Uint8Array[] = [];
    let sniffed = false;
    const sniff = (): void => {
      sniffed = true;
      if (looksLikeProgram(Buffer.concat(head))) throw refuseRunnable(baseName);
    };
    try {
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        bytes += chunk.length;
        if (!unlimited && bytes > maxBytes) throw downloadTooLarge(maxSizeMb);
        if (!sniffed) {
          head.push(chunk);
          if (bytes >= PROGRAM_SNIFF_BYTES) sniff();
        }
        if (!out.write(chunk)) await once(out, 'drain');
      }
      if (!sniffed) sniff();
      await new Promise<void>((resolve, reject) => out.end((err?: Error | null) => (err ? reject(err) : resolve())));
    } catch (streamErr) {
      if (!out.closed) await new Promise<void>((resolve) => { out.once('close', () => resolve()); out.destroy(); });
      throw streamErr;
    }

    await fs.rename(partPath, resolved);
    partPath = '';
    await recordDownloads([resolved]).catch(() => {});
    sendLog(`⬇️ [Flow] Downloaded ${(bytes / 1024).toFixed(0)} KB → ${resolved}`);
    return resolved;
  } catch (err) {
    if (partPath) await fs.rm(partPath, { force: true }).catch(() => { });
    if (err instanceof FlowUserError || err instanceof PrivateAddressRefusedError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      const seconds = String(Math.ceil(timeoutMs / 1_000));
      throw new FlowUserError('flow.error.downloadTimedOut', { seconds }, `file_download: timed out after ${seconds}s`);
    }
    throw new Error(`file_download: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    clearTimeout(timer);
  }
}
