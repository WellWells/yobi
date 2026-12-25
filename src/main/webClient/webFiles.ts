import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import type * as http from 'node:http';
import * as path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { isLocalFilePath, turnMediaKind, turnMediaMimeType } from '../../shared/turnMedia';
import { WEB_API_PATH } from '../../shared/webApp';
import type { WebFile } from '../../shared/webApp';
import { stashRoot } from '../attachmentStash';
import { chatMediaDir } from '../chatMedia';
import { conversationPathKey } from '../conversationPaths';
import { withRunAttachments } from '../flow/agent/agentAccess';
import { checkAgentPath, getAgentFileRoots } from '../flow/agent/agentSandbox';
import { isRemoteDrive } from '../flow/agent/localVolumes';
import { isNonLocal, resolveReal } from '../flow/agent/rootContainment';
import { parseByteRange } from '../turnMediaProtocol';
import { RefusedRequest, writeHead } from '../yobiApi/apiHttp';

const FILE_POLICY = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'; sandbox";
const SAVED_MS = 30 * 60_000;

const isOwnDisk = async (file: string): Promise<boolean> => isLocalFilePath(file) && !isNonLocal(file) && !await isRemoteDrive(file);

export async function webGone(file: string): Promise<boolean> {
  if (!await isOwnDisk(file)) return false;
  return fs.lstat(file).then(() => false, (err: NodeJS.ErrnoException) => err.code === 'ENOENT');
}

export async function webReadable(file: string): Promise<{ size: number } | null> {
  if (!await isOwnDisk(file)) return null;
  const own = [chatMediaDir(), stashRoot()];
  const roots = [...await getAgentFileRoots(false), ...own];
  const realRoots = await Promise.all(roots.map((root) => resolveReal(root)));
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile()) return null;
    const real = await fs.realpath(file);
    const asNamed = roots.flatMap((root, index) => {
      const inside = path.relative(root, file);
      return inside.startsWith('..') || path.isAbsolute(inside) ? [] : [path.join(realRoots[index], inside)];
    });
    if (![path.resolve(file), ...asNamed].some((name) => conversationPathKey(name) === conversationPathKey(real))) return null;
    if (isNonLocal(real)) return null;
    const kept = { files: () => [file], roots: () => own };
    const { reason } = await withRunAttachments(kept, () => checkAgentPath(file, roots, false, true));
    return reason === 'allowed' ? { size: stat.size } : null;
  } catch {
    return null;
  }
}

function disposition(name: string, inline: boolean): string {
  const plain = name.replace(/[\p{Cc}\p{Surrogate}]/gu, '_');
  const encoded = encodeURIComponent(plain).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encoded}`;
}

async function sendFile(req: http.IncomingMessage, res: http.ServerResponse, file: string, save: boolean): Promise<void> {
  const handle = await fs.open(file, 'r').catch(() => null);
  if (!handle) throw new RefusedRequest(404, 'not_found');
  try {
    const { size, mtimeMs } = await handle.stat();
    const inline = !save && turnMediaKind(file) !== null;
    const type = inline ? turnMediaMimeType(file) : 'application/octet-stream';
    const etag = `"${Math.round(mtimeMs).toString(36)}-${size.toString(36)}"`;
    const headers = {
      'content-security-policy': FILE_POLICY,
      'cross-origin-resource-policy': 'same-origin',
      'accept-ranges': 'bytes',
      'content-disposition': disposition(path.basename(file), inline),
      'cache-control': inline ? 'private, no-cache' : 'no-store',
      etag,
    };
    if (inline && req.headers['if-none-match'] === etag) {
      writeHead(res, 304, type, headers);
      res.end();
      return;
    }
    const range = size ? parseByteRange(req.headers.range ?? null, size) : null;
    if (range === 'invalid') {
      writeHead(res, 416, type, { ...headers, 'content-range': `bytes */${size}` });
      res.end();
      return;
    }
    const { start, end } = range ?? { start: 0, end: size - 1 };
    writeHead(res, range ? 206 : 200, type, {
      ...headers,
      'content-length': size ? end - start + 1 : 0,
      ...(range ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}),
    });
    if (!size) {
      res.end();
      return;
    }
    await pipeline(handle.createReadStream({ start, end, autoClose: false }), res).catch(() => { res.destroy(); });
  } finally {
    await handle.close().catch(() => undefined);
  }
}

interface Saved {
  keyId: string;
  file: string;
  expiresAt: number;
}

export interface WebFiles {
  media: (req: http.IncomingMessage, res: http.ServerResponse, file: string, save: boolean) => Promise<void>;
  place: (suggested: string) => Promise<string>;
  offer: (keyId: string, placed: readonly string[]) => Promise<WebFile[]>;
  saved: (req: http.IncomingMessage, res: http.ServerResponse, ticket: string, keyId: string) => Promise<void>;
  forget: (keyId: string) => void;
}

export function createWebFiles(root: string): WebFiles {
  const tickets = new Map<string, Saved>();
  const emptied = fs.rm(root, { recursive: true, force: true }).catch(() => undefined);

  const drop = (ticket: string): void => {
    const saved = tickets.get(ticket);
    tickets.delete(ticket);
    if (saved) void fs.rm(path.dirname(saved.file), { recursive: true, force: true }).catch(() => undefined);
  };

  return {
    async media(req, res, file, save) {
      if (!file || !await webReadable(file)) throw new RefusedRequest(404, 'not_found');
      await sendFile(req, res, file, save);
    },

    async place(suggested) {
      await emptied;
      const folder = path.join(root, randomUUID());
      await fs.mkdir(folder, { recursive: true });
      return path.join(folder, path.basename(suggested) || 'yobi');
    },

    async offer(keyId, placed) {
      const now = Date.now();
      for (const [ticket, { expiresAt }] of tickets) if (expiresAt <= now) drop(ticket);
      const files: WebFile[] = [];
      for (const file of placed) {
        if (!(await fs.stat(file).catch(() => null))?.isFile()) {
          void fs.rm(path.dirname(file), { recursive: true, force: true }).catch(() => undefined);
          continue;
        }
        const ticket = randomUUID();
        tickets.set(ticket, { keyId, file, expiresAt: now + SAVED_MS });
        files.push({ name: path.basename(file), url: `${WEB_API_PATH.slice(1)}saved/${ticket}` });
      }
      return files;
    },

    async saved(req, res, ticket, keyId) {
      const saved = tickets.get(ticket);
      if (!saved || saved.keyId !== keyId || saved.expiresAt <= Date.now()) throw new RefusedRequest(404, 'not_found');
      await sendFile(req, res, saved.file, true);
    },

    forget(keyId) {
      for (const [ticket, saved] of tickets) if (saved.keyId === keyId) drop(ticket);
    },
  };
}
