import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { writeFileAtomic } from './atomicWrite';
import { getFlowDataDir } from './flow/paths';
import { sendLog } from './helpers';
import { extractTurnMetas } from '../shared/conversationDoc';
import { isConversationId } from '../shared/conversationHistory';
import { conversationPathKey } from './conversationPaths';
import { conversationIdAt, resolveConversationPath } from './conversationIndex';
import { currentConversation, isCurrentConversation, leaveConversation } from './botChat/botWork';
import type { BotPlatform } from '../shared/types';

export interface BotSession {
  path: string;
  id?: string;
  othersText?: true;
}

type SessionMap = Record<string, BotSession>;

let cache: SessionMap | null = null;
let writeChain: Promise<void> = Promise.resolve();

function storePath(): string {
  return path.join(getFlowDataDir(), 'bot-conversations.json');
}

export function parseBotSession(value: unknown): BotSession | null {
  if (typeof value === 'string') return value ? { path: value } : null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { path: filePath, id, othersText } = value as Record<string, unknown>;
  if (typeof filePath !== 'string' || !filePath) return null;
  return { path: filePath, ...(isConversationId(id) ? { id } : {}), ...(othersText === true ? { othersText } : {}) };
}

async function load(): Promise<SessionMap> {
  if (cache) return cache;
  try {
    const raw = await fs.readFile(storePath(), 'utf-8');
    const parsed: unknown = JSON.parse(raw);
    const sessions: SessionMap = {};
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
        const session = parseBotSession(value);
        if (session) sessions[key] = session;
      }
    }
    cache = sessions;
  } catch {
    cache = {};
  }
  return cache;
}

function storedValue(session: BotSession): string | BotSession {
  if (!session.id && !session.othersText) return session.path;
  return { path: session.path, ...(session.id ? { id: session.id } : {}), ...(session.othersText ? { othersText: true } : {}) };
}

function persist(): Promise<void> {
  const snapshot = Object.fromEntries(Object.entries(cache ?? {}).map(([key, session]) => [key, storedValue(session)]));
  writeChain = writeChain
    .then(async () => {
      const file = storePath();
      await fs.mkdir(path.dirname(file), { recursive: true });
      await writeFileAtomic(file, JSON.stringify(snapshot, null, 2));
    })
    .catch((err: unknown) => {
      sendLog(`⚠️ [Bot] could not save conversation sessions: ${err instanceof Error ? err.message : String(err)}`);
    });
  return writeChain;
}

export const BOT_CONVERSATION_IDLE_MS = 6 * 60 * 60_000;

async function lastActivityAt(conversationPath: string): Promise<number> {
  const raw = await fs.readFile(conversationPath, 'utf-8');
  const stamp = extractTurnMetas(raw).at(-1)?.t;
  const parsed = stamp ? Date.parse(stamp) : Number.NaN;
  if (Number.isFinite(parsed)) return parsed;
  return (await fs.stat(conversationPath)).mtimeMs;
}

export async function getBotConversation(chatKey: string, now = Date.now()): Promise<string | null> {
  const sessions = await load();
  const session = sessions[chatKey];
  if (!session) return null;
  const conversationPath = await resolveConversationPath(session);
  let lastAt: number;
  try {
    if (!conversationPath) throw new Error('conversation file is gone');
    lastAt = await lastActivityAt(conversationPath);
  } catch {
    delete sessions[chatKey];
    await persist();
    return null;
  }
  if (conversationPath !== session.path && sessions[chatKey] === session) {
    sessions[chatKey] = { ...session, path: conversationPath };
    await persist();
  }
  if (now - lastAt < BOT_CONVERSATION_IDLE_MS) return conversationPath;
  sendLog(`[Bot] ${chatKey} idle since ${new Date(lastAt).toISOString()} — starting a new conversation`);
  return null;
}

export async function setBotConversation(chatKey: string, conversationPath: string, othersText = false): Promise<void> {
  if (!chatKey || !conversationPath) return;
  const asked = currentConversation(chatKey);
  const sessions = await load();
  const id = (await conversationIdAt(conversationPath)) ?? undefined;
  if (!isCurrentConversation(chatKey, asked)) return;
  const current = sessions[chatKey];
  const sameFile = current?.path === conversationPath;
  const marked = othersText || (sameFile && current?.othersText === true);
  if (sameFile && current?.id === id && (current?.othersText === true) === marked) return;
  sessions[chatKey] = { path: conversationPath, ...(id ? { id } : {}), ...(marked ? { othersText: true as const } : {}) };
  await persist();
}

export async function markBotConversationOthersText(chatKey: string, conversationPath: string): Promise<void> {
  const sessions = await load();
  const current = sessions[chatKey];
  if (!current || current.othersText || conversationPathKey(current.path) !== conversationPathKey(conversationPath)) return;
  sessions[chatKey] = { ...current, othersText: true };
  await persist();
}

export async function botConversationHasOthersText(chatKey: string, conversationPath: string | null | undefined): Promise<boolean> {
  if (!conversationPath) return false;
  const session = (await load())[chatKey];
  return session?.othersText === true && conversationPathKey(session.path) === conversationPathKey(conversationPath);
}

export async function repointBotConversations(
  moves: ReadonlyArray<{ from: string; to: string; id?: string }>,
): Promise<number> {
  if (moves.length === 0) return 0;
  const sessions = await load();
  const byOldPath = new Map(moves.map((move) => [conversationPathKey(move.from), move]));
  let changed = 0;
  for (const [key, session] of Object.entries(sessions)) {
    const move = byOldPath.get(conversationPathKey(session.path));
    if (!move) continue;
    const id = move.id ?? session.id;
    sessions[key] = { path: move.to, ...(id ? { id } : {}), ...(session.othersText ? { othersText: true as const } : {}) };
    changed += 1;
  }
  if (changed > 0) await persist();
  return changed;
}

export async function clearBotConversation(chatKey: string): Promise<boolean> {
  leaveConversation(chatKey);
  const sessions = await load();
  if (!sessions[chatKey]) return false;
  delete sessions[chatKey];
  await persist();
  return true;
}

export async function listBotConversationKeys(): Promise<string[]> {
  return Object.keys(await load());
}

export function parseBotChatKey(
  key: string,
): { platform: string; chatId: string; userId: string } | null {
  const parts = key.split(':');
  if (parts.length !== 3) return null;
  const [platform, chatId, userId] = parts;
  if (!platform || !chatId || !userId) return null;
  return { platform, chatId, userId };
}

export function collectPairedUserIdsFromKeys(keys: string[], platform: BotPlatform): number[] {
  const ids = new Set<number>();
  for (const key of keys) {
    const parsed = parseBotChatKey(key);
    if (!parsed || parsed.platform !== platform || parsed.chatId !== parsed.userId) continue;
    const userId = Number(parsed.userId);
    if (!Number.isFinite(userId) || userId <= 0) continue;
    ids.add(userId);
  }
  return [...ids];
}

export async function clearBotConversationsForUser(platform: BotPlatform, userId: number): Promise<number> {
  leaveConversation(`${platform}:${userId}:${userId}`);
  const sessions = await load();
  const doomed = Object.keys(sessions).filter((key) => {
    const parsed = parseBotChatKey(key);
    return parsed?.platform === platform && Number(parsed.userId) === userId;
  });
  if (doomed.length === 0) return 0;
  for (const key of doomed) delete sessions[key];
  await persist();
  return doomed.length;
}

export function __resetBotConversationCache(): void {
  cache = null;
  writeChain = Promise.resolve();
}
