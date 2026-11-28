import { existsSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { AgentRunState } from '../../shared/types';
import type { ConversationTurn } from '../../shared/conversationDoc';
import type { ExportFile, ExportSourceKind, ExportedFile } from '../flow/agent/agentExportFile';
import { agentReadPathFor, agentWorkspaceDir, denyReasonForFileTool, getAgentFileRoots, resolveAgentReadPath } from '../flow/agent/agentSandbox';
import { FileToPdfError, fileToPdf } from '../pdf/fileToPdf';
import { saveRunState } from '../flow/agent/agentRunStore';
import { writeFileAtomic } from '../atomicWrite';
import { chatMediaDir } from '../chatMedia';
import { recordDownloads, yobiDownloadsDir } from '../downloadsCache';
import { reserveName } from '../flow/skills/savedDownloads';
import { sendLog } from '../helpers';
import { getProviderLabel } from '../providers';
import { exportAnswerFile } from './answerExport';
import type { AnswerExportSource } from './answerExport';
import { inChatMedia } from './agentPictures';
import { loadConversation } from './conversationStore';
import { ConversionRefused, convertForRun } from './agentConversions';

/*
 * `/agent`'s files: what `export_file` renders waits on the run's state for the answer, as a
 * drawn picture does, so a file made before a question still goes out with the answer after it.
 * Every file is made in the workspace (Downloads/Yobi), where the user finds the rest of what the
 * run downloaded and wrote, so one request's files never scatter across folders. A bot run's file is noted with the
 * downloads, so it goes with them after the time Settings > Downloader keeps them (nobody at the
 * computer asked to keep it), while a desktop run's stays.
 */

/** How a run's made files are kept: `transient` (a bot run) = they follow the downloads' keep time. */
export interface AgentFileKeeping {
  transient?: boolean;
}

type Source = AnswerExportSource & { from: ExportSourceKind };

const PROBE_CHARS = 16;
const MAX_PROBES = 6;

function lettersOf(text: string): string {
  return text.replace(/[^\p{L}\p{N}]+/gu, '');
}

/** Pieces of the replied-to text, spread across it, any of which identifies the answer. */
function probesOf(letters: string): string[] {
  if (letters.length <= PROBE_CHARS) return [letters];
  const last = letters.length - PROBE_CHARS;
  const count = Math.min(MAX_PROBES, Math.ceil(letters.length / PROBE_CHARS));
  return Array.from({ length: count }, (_, i) => {
    const at = Math.round((last * i) / (count - 1));
    return letters.slice(at, at + PROBE_CHARS);
  });
}

/**
 * The answer a replied-to bot message came from. The chat shows the answer rendered — no Markdown,
 * a link as its text, tables as lines, a long one cut into messages — so it is matched on letters
 * and digits alone, link targets left out, from pieces spread across it (the start may be a table
 * row the rendering reordered). Newest first.
 */
export function answerForReply(replied: string, turns: readonly ConversationTurn[]): ConversationTurn | null {
  const letters = lettersOf(replied);
  if (!letters) return null;
  const probes = probesOf(letters);
  for (const turn of [...turns].reverse()) {
    const response = lettersOf(turn.response.replace(/\]\([^)\s]*\)/g, ']'));
    if (probes.some((probe) => response.includes(probe))) return turn;
  }
  return null;
}

function fromTurn(turn: ConversationTurn, from: ExportSourceKind): Source {
  return { markdown: turn.response, title: '', prompt: turn.prompt, provider: turn.meta.p ?? '', from };
}

/**
 * What a "make it a PDF" with no text of the model's own means: the message the user replied to
 * (the whole answer it was part of when it is the bot's own), else the last answer in this chat.
 * This run's own turns (an earlier question of it) are not an answer.
 */
export async function exportSourceFor(state: AgentRunState): Promise<Source | { missing: 'reply' | 'answer' }> {
  const doc = state.conversationPath ? (await loadConversation(state.conversationPath))?.doc : null;
  const turns = (doc?.turns ?? []).filter((turn) => turn.meta.r !== state.runId && turn.response.trim());
  const reply = state.replyTo;
  if (reply) {
    const text = reply.text.trim();
    if (!text) return { missing: 'reply' };
    const answer = reply.self ? answerForReply(text, turns) : null;
    return answer ? fromTurn(answer, 'reply') : { markdown: text, title: '', prompt: '', provider: '', from: 'reply' };
  }
  const last = turns.at(-1);
  return last ? fromTurn(last, 'answer') : { missing: 'answer' };
}

async function keepDocument(state: AgentRunState, file: string, keeping: AgentFileKeeping): Promise<void> {
  if (keeping.transient) await recordDownloads([file]).catch(() => undefined);
  if (!(state.documents ?? []).includes(file)) state.documents = [...(state.documents ?? []), file];
  state.updatedAt = new Date().toISOString();
  await saveRunState(state);
}

/**
 * A fresh path in the workspace for a made file, under its own name (numbered when taken, reserved
 * at once so two exports never pick the same one).
 */
async function workspacePathFor(fileName: string): Promise<string> {
  const dir = await agentWorkspaceDir();
  return path.join(dir, await reserveName(dir, fileName));
}

/** The name the observation gives a made file: the path the file tools read it at. */
async function shownName(file: string): Promise<string> {
  return (await agentReadPathFor(file)) ?? path.basename(file);
}

/**
 * A file `export_file` names, as an absolute path the run may read: the same folders and the same
 * credential-name refusal as `file_read`. A run without file reads gets only its own attachments.
 */
async function readableFile(state: AgentRunState, asked: string, readsFiles: boolean): Promise<string | { refused: string }> {
  // The same permission as `file_read`: a bot account without the agent tools reads no local
  // file — but the file it sent with this very request is its own to convert.
  if (!readsFiles && !(await isRunAttachment(state, asked))) {
    return { refused: 'Local files cannot be read in this chat, so a file cannot be converted here. Tell the user.' };
  }
  const abs = await resolveAgentReadPath(asked);
  if (await denyReasonForFileTool('file_read', { path: abs }, await getAgentFileRoots())) {
    return { refused: `"${asked}" is outside the folders you may read (the workspace folder (Downloads/Yobi), Documents, Downloads, Desktop, chat-media).` };
  }
  if (!existsSync(abs)) return { refused: `"${asked}" does not exist. Check the name with file_list; never use a different file instead.` };
  return abs;
}

/**
 * `export_file` with one "file" and "pdf": a PDF of a file the run may read, named after it, in the
 * workspace like any made file. Markdown goes through the card renderer, so it looks like an
 * exported answer.
 */
async function exportFileAsPdf(state: AgentRunState, abs: string, title: string, keeping: AgentFileKeeping): Promise<ExportedFile> {
  let made;
  try {
    made = await fileToPdf(abs);
  } catch (err) {
    if (err instanceof FileToPdfError) return { refused: err.message };
    throw err;
  }
  if ('markdown' in made) {
    const file = await exportAnswerFile({ markdown: made.markdown, title, prompt: '', provider: '' }, 'pdf', await agentWorkspaceDir());
    await keepDocument(state, file.path, keeping);
    return { name: await shownName(file.path), format: file.format, from: 'file' };
  }
  const out = await workspacePathFor(`${path.parse(abs).name}.pdf`);
  try {
    await writeFileAtomic(out, made.pdf);
  } catch (err) {
    await fs.rm(out, { force: true }).catch(() => undefined);
    throw err;
  }
  await keepDocument(state, out, keeping);
  return { name: await shownName(out), format: 'pdf', from: 'file' };
}

/** Whether `asked` names one of the files attached to this run (its chat-media copy). */
async function isRunAttachment(state: AgentRunState, asked: string): Promise<boolean> {
  if (!state.attachments?.length) return false;
  const abs = path.resolve(await resolveAgentReadPath(asked));
  const same = (file: string): boolean => (process.platform === 'win32'
    ? path.resolve(file).toLowerCase() === abs.toLowerCase()
    : path.resolve(file) === abs);
  return (state.attachments ?? []).some(same);
}

/** `export_file` for one run: renders the file and keeps it on the run's state for the answer. */
export function agentFileExporter(state: AgentRunState, access: { readsFiles: boolean } = { readsFiles: false }, keeping: AgentFileKeeping = {}): ExportFile {
  return async (request) => {
    const { format, content, title, files: asked } = request;
    const files: string[] = [];
    for (const name of asked) {
      const abs = await readableFile(state, name, access.readsFiles);
      if (typeof abs !== 'string') return abs;
      files.push(abs);
    }
    if (format === 'pdf' && files.length === 1) return exportFileAsPdf(state, files[0], title, keeping);
    if (files.length > 0 || format === 'qr' || format === 'srt' || format === 'zip' || format === 'mp3') {
      // Each name is reserved as an empty file: one a failed conversion leaves is removed.
      const reserved: string[] = [];
      const drop = (list: readonly string[]) => Promise.all(list.map((file) => fs.rm(file, { force: true }).catch(() => undefined)));
      let made: string;
      try {
        made = await convertForRun(request, files, {
          pathFor: async (name) => {
            const file = await workspacePathFor(name);
            reserved.push(file);
            return file;
          },
          ...(request.signal ? { signal: request.signal } : {}),
        });
      } catch (err) {
        await drop(reserved);
        if (err instanceof ConversionRefused) return { refused: err.message };
        throw err;
      }
      await drop(reserved.filter((file) => file !== made));
      await keepDocument(state, made, keeping);
      return { name: await shownName(made), format: path.extname(made).slice(1).toLowerCase(), from: files.length > 0 ? 'file' : 'content' };
    }
    const source: Source | { missing: 'reply' | 'answer' } = content
      ? { markdown: content, title, prompt: '', provider: getProviderLabel(state.providerUrl), from: 'content' }
      : await exportSourceFor(state);
    if ('missing' in source) return source;
    // An answer drawn as a card: PDF, PNG or WebP ("jpg" asks for a picture, and the card is a PNG).
    const file = await exportAnswerFile({ ...source, title: title || source.title }, format === 'webp' || format === 'pdf' ? format : 'png', await agentWorkspaceDir());
    await keepDocument(state, file.path, keeping);
    return { name: await shownName(file.path), format: file.format, from: source.from };
  };
}

/** Downloads/Yobi, or null when the Downloads folder cannot be read: then only chat media counts. */
function workspaceOrNull(): string | null {
  try {
    return yobiDownloadsDir();
  } catch {
    return null;
  }
}

function insideFolder(dir: string, file: string): boolean {
  const rel = path.relative(path.resolve(dir), path.resolve(file));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/**
 * The files to send with the answer. Read from a run file, so only names in a folder Yobi makes
 * them in count: the workspace (Downloads/Yobi, `workspace`) and, for an older run file,
 * the chat media folder (`dir`). An edited run file can name nothing else on this computer.
 */
export function runDocuments(state: AgentRunState, dir?: string, workspace?: string): string[] {
  const media = new Set(inChatMedia(state.documents, dir));
  const root = workspace ?? workspaceOrNull();
  const list: unknown[] = Array.isArray(state.documents) ? state.documents : [];
  return list.filter((file): file is string => typeof file === 'string' && file !== '' && (media.has(file) || (root !== null && insideFolder(root, file))));
}

/** The copy a run's connector-written file gets in the chat media folder: one per source per run. */
export function keptDocumentName(runId: string, file: string): string {
  const tag = runId.replace(/[^A-Za-z0-9]/g, '').slice(0, 12) || 'run';
  return `${tag}-${path.basename(file)}`;
}

/**
 * Keeps the files a built-in connector wrote for one run (an edited spreadsheet, a translated
 * subtitle) for the answer like `export_file`'s. A file already in the workspace is kept where it
 * is: the connectors write only there, and a later edit of it is the same file, not a second one.
 * One anywhere else is copied into the chat media folder under one name per run, since a bot sends
 * only what lies in a folder Yobi makes files in.
 */
export function agentDocumentKeeper(state: AgentRunState, keeping: AgentFileKeeping = {}): (files: readonly string[]) => Promise<void> {
  return async (files) => {
    const workspace = workspaceOrNull();
    const dir = chatMediaDir();
    const kept: string[] = [];
    for (const file of files) {
      try {
        if (workspace && insideFolder(workspace, file)) {
          if (existsSync(file)) kept.push(path.resolve(file));
          continue;
        }
        await fs.mkdir(dir, { recursive: true });
        const copy = path.join(dir, keptDocumentName(state.runId, file));
        await writeFileAtomic(copy, await fs.readFile(file));
        kept.push(copy);
      } catch (err) {
        sendLog(`⚠️ [Agent] Edited file not kept: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (kept.length === 0) return;
    if (keeping.transient && workspace) await recordDownloads(kept.filter((file) => insideFolder(workspace, file))).catch(() => undefined);
    const fresh = [...new Set(kept)].filter((file) => !(state.documents ?? []).includes(file));
    if (fresh.length > 0) state.documents = [...(state.documents ?? []), ...fresh];
    state.updatedAt = new Date().toISOString();
    await saveRunState(state);
  };
}
