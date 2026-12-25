import { existsSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { AgentRunState } from '../../shared/types';
import type { ConversationTurn } from '../../shared/conversationDoc';
import type { ExportFile, ExportSourceKind, ExportedFile } from '../flow/agent/agentExportFile';
import { agentReadPathFor, agentWorkspaceDir, denyReasonForFileTool, getAgentFileRoots, resolveAgentReadPath } from '../flow/agent/agentSandbox';
import { sensitivePathReason } from '../flow/agent/sensitivePaths';
import { appPrivateDirs } from '../flow/agent/readScope';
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
import { pickStockCharts, weatherNamed, widgetsNamed } from './agentCharts';
import { stockChartsOf } from '../../shared/stockChart';
import { chartsAsFirstShown } from '../../shared/turnCharts';
import { weatherChartsOf } from '../../shared/weatherChart';
import { widgetsOf } from '../../shared/widgets/turnWidgets';
import { ConversionRefused, convertForRun } from './agentConversions';

export interface AgentFileKeeping {
  transient?: boolean;
  inPlace?: boolean;
}

export interface AgentExportAccess {
  readsFiles: boolean;
  readAnywhere?: boolean;
}

type Source = AnswerExportSource & { from: ExportSourceKind };

const PROBE_CHARS = 16;
const MAX_PROBES = 6;

function lettersOf(text: string): string {
  return text.replace(/[^\p{L}\p{N}]+/gu, '');
}

function probesOf(letters: string): string[] {
  if (letters.length <= PROBE_CHARS) return [letters];
  const last = letters.length - PROBE_CHARS;
  const count = Math.min(MAX_PROBES, Math.ceil(letters.length / PROBE_CHARS));
  return Array.from({ length: count }, (_, i) => {
    const at = Math.round((last * i) / (count - 1));
    return letters.slice(at, at + PROBE_CHARS);
  });
}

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
  return { markdown: turn.response, title: '', prompt: turn.prompt, provider: turn.meta.p ?? '', ...chartsAsFirstShown(stockChartsOf(turn.meta), weatherChartsOf(turn.meta), widgetsOf(turn.meta)), from };
}

async function chartsForContent(state: AgentRunState, content: string): Promise<Pick<Source, 'charts'>> {
  const { picked } = await pickStockCharts(state.stockCharts ?? [], content);
  const weather = weatherNamed(state.weatherCharts ?? [], content);
  const widgets = widgetsNamed(state.widgets ?? [], content);
  if (picked.length > 0 || weather.length > 0 || widgets.length > 0 || !state.conversationPath) return chartsAsFirstShown(picked, weather, widgets);
  const held = (await loadConversation(state.conversationPath))?.doc.turns.at(-1)?.meta ?? {};
  return chartsAsFirstShown((await pickStockCharts(stockChartsOf(held), content)).picked, weatherNamed(weatherChartsOf(held), content), widgetsNamed(widgetsOf(held), content));
}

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

async function workspacePathFor(fileName: string): Promise<string> {
  const dir = await agentWorkspaceDir();
  return path.join(dir, await reserveName(dir, fileName));
}

async function shownName(file: string): Promise<string> {
  return (await agentReadPathFor(file)) ?? path.basename(file);
}

async function readableFile(state: AgentRunState, asked: string, access: AgentExportAccess): Promise<string | { refused: string }> {
  if (!access.readsFiles && !(await isRunAttachment(state, asked))) {
    return { refused: 'Local files cannot be read in this chat, so a file cannot be converted here. Tell the user.' };
  }
  const abs = await resolveAgentReadPath(asked);
  const denied = await denyReasonForFileTool('file_read', { path: asked }, await getAgentFileRoots(), access.readsFiles && access.readAnywhere === true);
  if (denied) return { refused: denied };
  if (!existsSync(abs)) return { refused: `"${asked}" does not exist. Check the name with file_list; never use a different file instead.` };
  return abs;
}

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

async function isRunAttachment(state: AgentRunState, asked: string): Promise<boolean> {
  if (!state.attachments?.length) return false;
  const abs = path.resolve(await resolveAgentReadPath(asked));
  const same = (file: string): boolean => (process.platform === 'win32'
    ? path.resolve(file).toLowerCase() === abs.toLowerCase()
    : path.resolve(file) === abs);
  return (state.attachments ?? []).some(same);
}

export function agentFileExporter(state: AgentRunState, access: AgentExportAccess = { readsFiles: false }, keeping: AgentFileKeeping = {}): ExportFile {
  return async (request) => {
    const { format, content, title, files: asked } = request;
    const files: string[] = [];
    for (const name of asked) {
      const abs = await readableFile(state, name, access);
      if (typeof abs !== 'string') return abs;
      files.push(abs);
    }
    if (format === 'pdf' && files.length === 1) return exportFileAsPdf(state, files[0], title, keeping);
    if (files.length > 0 || format === 'qr' || format === 'srt' || format === 'zip' || format === 'mp3') {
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
      ? { markdown: content, title, prompt: '', provider: getProviderLabel(state.providerUrl), ...await chartsForContent(state, content), from: 'content' }
      : await exportSourceFor(state);
    if ('missing' in source) return source;
    const file = await exportAnswerFile({ ...source, title: title || source.title }, format === 'webp' || format === 'pdf' ? format : 'png', await agentWorkspaceDir());
    await keepDocument(state, file.path, keeping);
    return { name: await shownName(file.path), format: file.format, from: source.from };
  };
}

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

export function runDocuments(state: AgentRunState, dir?: string, workspace?: string, inPlace = false): string[] {
  const media = new Set(inChatMedia(state.documents, dir));
  const root = workspace ?? workspaceOrNull();
  const list: unknown[] = Array.isArray(state.documents) ? state.documents : [];
  const beside = (file: string): boolean => inPlace && path.isAbsolute(file) && sensitivePathReason(file, [], appPrivateDirs()) === null;
  return list.filter((file): file is string => typeof file === 'string' && file !== ''
    && (media.has(file) || (root !== null && insideFolder(root, file)) || beside(file)));
}

export function keptDocumentName(runId: string, file: string): string {
  const tag = runId.replace(/[^A-Za-z0-9]/g, '').slice(0, 12) || 'run';
  return `${tag}-${path.basename(file)}`;
}

export function agentDocumentKeeper(state: AgentRunState, keeping: AgentFileKeeping = {}): (files: readonly string[]) => Promise<void> {
  return async (files) => {
    const workspace = workspaceOrNull();
    const dir = chatMediaDir();
    const kept: string[] = [];
    for (const file of files) {
      try {
        if ((workspace && insideFolder(workspace, file)) || keeping.inPlace) {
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
