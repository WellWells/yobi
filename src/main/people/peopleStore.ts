import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { shell } from 'electron';
import { parseConversationDoc, readTurnMedia, removeThreadMeta, replaceTurnMeta, withConversationTitle } from '../../shared/conversationDoc';
import type { ConversationDoc, TurnMeta } from '../../shared/conversationDoc';
import { cleanTitle } from '../../shared/conversationTitle';
import type { PersonConversation, PersonConversationDoc } from '../../shared/people';
import { writeFileAtomic } from '../atomicWrite';
import { inChatMedia } from '../chat/agentPictures';
import { appendConversationTurn, conversationAliases, loadConversation, withConversationFile } from '../chat/conversationStore';
import { buildOutputFile, getUniquePath } from '../files';
import { createConversationPlaceholder } from '../output';
import { isPersonId } from './peopleConfig';
import { peopleRoot } from './peoplePaths';

const MEDIA_REF = /^\/([^/]+)\/(\d+)-(\d+)\/([^/]+)$/;

function folderOf(personId: string): string {
  if (!isPersonId(personId)) throw new Error('not a person');
  return path.join(peopleRoot(), personId);
}

async function filesOf(personId: string): Promise<string[]> {
  const folder = folderOf(personId);
  const entries = await fs.readdir(folder, { withFileTypes: true }).catch(() => []);
  return entries
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.') && entry.name.endsWith('.md'))
    .map((entry) => path.join(folder, entry.name));
}

export function conversationIdOfFile(file: string): string {
  return path.basename(file, '.md');
}

export async function conversationFileOf(personId: string, id: unknown): Promise<string | null> {
  return (await filesOf(personId)).find((file) => conversationIdOfFile(file) === id) ?? null;
}

export async function listConversations(personId: string): Promise<PersonConversation[]> {
  const aliases = await conversationAliases();
  const listed = await Promise.all((await filesOf(personId)).map(async (file): Promise<PersonConversation | null> => {
    const raw = await fs.readFile(file, 'utf-8').catch(() => null);
    if (raw === null) return null;
    const { preview, timestamp, provider } = buildOutputFile(file, raw, aliases);
    return { id: conversationIdOfFile(file), title: preview, ...(provider ? { provider } : {}), at: timestamp };
  }));
  return listed.filter((one) => one !== null).sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id));
}

export async function openConversation(personId: string, prompt: string): Promise<string> {
  return (await createConversationPlaceholder({ outputDir: folderOf(personId), prompt })).path;
}

export function keepUnanswered(file: string, prompt: string, reason: string): Promise<void> {
  return appendConversationTurn(file, { prompt, response: '', meta: { t: new Date().toISOString(), err: reason } });
}

function shownMeta({ p, t, lyrics, err, pc, sc, wc }: TurnMeta, media: string[]): TurnMeta {
  return JSON.parse(JSON.stringify({ p, t, lyrics, err, pc, sc, wc, ...(media.length ? { mv: media } : {}) })) as TurnMeta;
}

function shownDoc(doc: ConversationDoc, mediaOf: (meta: TurnMeta, turn: number) => string[]): ConversationDoc {
  return {
    title: doc.title,
    provider: doc.provider,
    time: doc.time,
    thread: { v: 1 },
    turns: doc.turns.map(({ prompt, response, meta }, turn) => ({ prompt, response, meta: shownMeta(meta, mediaOf(meta, turn)) })),
  };
}

export async function readConversation(personId: string, id: unknown, forAdmin = false): Promise<PersonConversationDoc | null> {
  const file = await conversationFileOf(personId, id);
  const loaded = file ? await loadConversation(file) : null;
  if (!file || !loaded) return null;
  const name = conversationIdOfFile(file);
  const refs = (meta: TurnMeta, turn: number): string[] =>
    readTurnMedia(meta).map((media, index) => `/${name}/${turn}-${index}/${path.basename(media)}`);
  return { id: name, doc: shownDoc(loaded.doc, forAdmin ? readTurnMedia : refs) };
}

export async function mediaFileOf(personId: string, ref: string): Promise<string | null> {
  const [, id, turn, index] = MEDIA_REF.exec(ref) ?? [];
  const file = id ? await conversationFileOf(personId, id) : null;
  const loaded = file ? await loadConversation(file) : null;
  return inChatMedia([readTurnMedia(loaded?.doc.turns[Number(turn)]?.meta)[Number(index)]])[0] ?? null;
}

export async function renameConversation(personId: string, id: unknown, title: unknown): Promise<boolean> {
  const file = await conversationFileOf(personId, id);
  const name = typeof title === 'string' ? cleanTitle(title) : '';
  if (!file || !name) return false;
  await withConversationFile(file, async () => {
    const next = withConversationTitle(await fs.readFile(file, 'utf-8'), name);
    if (next !== null) await writeFileAtomic(file, next);
  });
  return true;
}

export async function trashConversation(personId: string, id: unknown): Promise<boolean> {
  const file = await conversationFileOf(personId, id);
  if (!file) return false;
  await withConversationFile(file, () => shell.trashItem(file));
  return true;
}

export async function trashPerson(personId: string): Promise<void> {
  const folder = folderOf(personId);
  if (await fs.stat(folder).then(() => true, () => false)) await shell.trashItem(folder);
}

export function copyConversation(personId: string, id: unknown, outputDir: string): Promise<string | null> {
  const copy = copying.then(() => makeCopy(personId, id, outputDir));
  copying = copy.catch(() => undefined);
  return copy;
}

let copying: Promise<unknown> = Promise.resolve();

async function makeCopy(personId: string, id: unknown, outputDir: string): Promise<string | null> {
  const file = await conversationFileOf(personId, id);
  if (!file) return null;
  const aliases = await conversationAliases();
  let raw = removeThreadMeta(await fs.readFile(file, 'utf-8'));
  parseConversationDoc(raw, aliases).turns.forEach(({ meta: { r: _run, st: _step, ch: _choices, ...meta } }, index) => {
    raw = replaceTurnMeta(raw, aliases, index, meta) ?? raw;
  });
  await fs.mkdir(outputDir, { recursive: true });
  const target = await getUniquePath(path.join(outputDir, path.basename(file)), '');
  await writeFileAtomic(target, raw);
  return target;
}
