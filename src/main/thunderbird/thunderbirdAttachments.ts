import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { DOCUMENTS_META_KEY, PICTURES_META_KEY } from '../mcp/mcpTypes';

/**
 * Attachments Thunderbird saved for a `getMessage`/`getMessages` call (`saveAttachments`), moved
 * into the workspace folder (Downloads/Yobi). Thunderbird leaves them in
 * <OS temp>/thunderbird-mcp/<messageId>/, which the /agent read sandbox does not cover. Each one
 * goes through the same rules as a Mail connector attachment (programs, macros and archives refused, 50 MB, marked
 * as from the internet), its `filePath` becomes the path the file tools take, and the file rides
 * `_meta` to go out with the answer. The read sandbox is never widened to the temp folder.
 */
export interface AttachmentMoveDeps {
  /** Saves an attachment's bytes into the workspace folder; throws, with the reason, to refuse it. */
  save: (name: string, content: Buffer) => Promise<string>;
  /** The path the file tools take for a saved file; null outside their folders. */
  readPathFor: (file: string) => Promise<string | null>;
  /** The largest attachment read at all. */
  maxBytes: number;
  /** Where Thunderbird saves attachments; only a file inside it is moved. */
  tempRoot?: string;
}

const MOVED_TOOLS = new Set(['getMessage', 'getMessages']);

export function thunderbirdTempRoot(): string {
  return path.join(os.tmpdir(), 'thunderbird-mcp');
}

async function realOrNull(file: string): Promise<string | null> {
  return fs.realpath(file).catch(() => null);
}

function isInside(root: string, file: string): boolean {
  const rel = path.relative(root, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

interface Moved {
  shown?: string;
  saved?: string;
  refused?: string;
}

async function moveOne(filePath: string, root: string, deps: AttachmentMoveDeps): Promise<Moved | null> {
  const real = await realOrNull(filePath);
  // Only Thunderbird's own temp folder: a reply naming any other file must not pull it in.
  if (!real || !isInside(root, real)) return null;
  const name = path.basename(real);
  try {
    const size = (await fs.stat(real)).size;
    if (size > deps.maxBytes) return { refused: `"${name}" is larger than ${Math.round(deps.maxBytes / 1024 / 1024)} MB; the user can save it from Thunderbird` };
    const saved = await deps.save(name, await fs.readFile(real));
    return { saved, shown: (await deps.readPathFor(saved)) ?? path.basename(saved) };
  } catch (err) {
    return { refused: err instanceof Error ? err.message : String(err) };
  } finally {
    await fs.rm(real, { force: true }).catch(() => {});
  }
}

/** Every `filePath` in a parsed result, rewritten in place; the saved files are returned. */
async function rewrite(node: unknown, root: string, deps: AttachmentMoveDeps, saved: string[]): Promise<void> {
  if (Array.isArray(node)) {
    for (const item of node) await rewrite(item, root, deps, saved);
    return;
  }
  if (!node || typeof node !== 'object') return;
  const record = node as Record<string, unknown>;
  if (typeof record.filePath === 'string') {
    const moved = await moveOne(record.filePath, root, deps);
    if (moved?.saved) {
      record.filePath = moved.shown;
      saved.push(moved.saved);
    } else if (moved?.refused) {
      delete record.filePath;
      record.notSaved = moved.refused;
    } else {
      // Not Thunderbird's: never handed to the model as a path it could use.
      delete record.filePath;
    }
  }
  for (const [key, value] of Object.entries(record)) {
    if (key !== 'filePath' && value && typeof value === 'object') await rewrite(value, root, deps, saved);
  }
}

/**
 * The result without the file lists the registry trusts from a built-in connector: the bridge is the
 * add-on author's code, so only files Yobi moved itself may be named there.
 */
function withoutBridgeFiles(result: CallToolResult): CallToolResult {
  const meta = result._meta;
  if (!meta || !(DOCUMENTS_META_KEY in meta || PICTURES_META_KEY in meta)) return result;
  const { [DOCUMENTS_META_KEY]: _documents, [PICTURES_META_KEY]: _pictures, ...rest } = meta;
  return { ...result, _meta: rest };
}

export async function finishThunderbirdCall(toolName: string, reply: CallToolResult, deps: AttachmentMoveDeps): Promise<CallToolResult> {
  const result = withoutBridgeFiles(reply);
  if (!MOVED_TOOLS.has(toolName) || result.isError === true || !result.content?.some((item) => item.type === 'text' && item.text.includes('filePath'))) return result;
  const root = (await realOrNull(deps.tempRoot ?? thunderbirdTempRoot())) ?? (deps.tempRoot ?? thunderbirdTempRoot());
  const saved: string[] = [];
  const content: CallToolResult['content'] = [];
  for (const item of result.content) {
    if (item.type !== 'text' || !item.text.includes('filePath')) {
      content.push(item);
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(item.text);
    } catch {
      content.push(item);
      continue;
    }
    await rewrite(parsed, root, deps, saved);
    content.push({ ...item, text: JSON.stringify(parsed) });
  }
  if (saved.length === 0) return { ...result, content };
  return { ...result, content, _meta: { ...(result._meta ?? {}), [DOCUMENTS_META_KEY]: saved } };
}
