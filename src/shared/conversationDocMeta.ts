import type { MemoryNote } from './userMemory';
import type { TurnPostCard } from './postCard';
import type { TurnStockChart } from './stockChart';
import type { TurnWeatherChart } from './weatherChart';
import type { TurnWidget } from './widgets/turnWidgets';
import type { TurnProviderSwitch } from './providerFallback';
import { YTDL_CHAT_FLOW_ID, turnButtonCommands } from './builtinFlows';
import { parseYoutubeSearchUrl } from './linkSites/youtubeSearchLinks';
import { strictYoutubeVideoId } from './youtubeUrl';
import { isStoryLink, parseXMediaInput } from './xMedia';
import { isLocalFilePath, turnMediaKind } from './turnMedia';
import { BUILTIN_AGENT_COMMAND } from './types';
import { cleanRecap } from './recap';
import { readPlaceButtons, type PlaceAction, type TurnPlace } from './placeLine';

export interface ThreadMeta {
  v: 1;
  id?: string;
  provider?: string;
  threadUrl?: string;
  threadTurns?: number;
  threadAt?: string;
  summary?: string;
  summarizedTurns?: number;
  mcp?: string[];
  kb?: string[];
  kbOnly?: boolean;
  kbFiles?: Record<string, string[]>;
  web?: boolean;
  agent?: boolean;
  map?: MapPlaceRef;
  notion?: NotionLink;
  pinned?: boolean;
}

export interface NotionLink {
  server: string;
  page: string;
  url: string;
  icon?: string;
  at: string;
}

export interface MapPlaceRef {
  url: string;
  place: string;
}

export function readMapPlaceRef(thread: ThreadMeta): MapPlaceRef | undefined {
  const raw: unknown = thread.map;
  if (!raw || typeof raw !== 'object') return undefined;
  const { url, place } = raw as Record<string, unknown>;
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url) || typeof place !== 'string') return undefined;
  return { url, place };
}

export function readThreadSummary({ thread, turns }: { thread: ThreadMeta; turns: ConversationTurn[] }): {
  summary: string;
  covered: number;
  rest: ConversationTurn[];
} {
  const covered: unknown = thread.summarizedTurns;
  if (!thread.summary?.trim() || typeof covered !== 'number' || !Number.isInteger(covered) || covered < 1 || covered > turns.length) {
    return { summary: '', covered: 0, rest: turns };
  }
  return { summary: thread.summary, covered, rest: turns.slice(covered) };
}

export interface TurnMeta {
  lyrics?: string;
  p?: string;
  t?: string;
  d?: number;
  m?: 'native' | 'replay';
  fb?: 1;
  sw?: TurnProviderSwitch;
  c?: string;
  a?: string[];
  af?: string[];
  dropped?: number;
  summarized?: number;
  ti?: number;
  to?: number;
  tx?: 1;
  tc?: number;
  r?: string;
  st?: string;
  ch?: string[];
  mem?: MemoryNote[];
  sent?: string;
  rc?: string;
  ed?: string;
  tr?: TurnTranslation;
  bt?: TurnButton[];
  fl?: string[];
  im?: number[];
  ir?: string[];
  mv?: string[];
  xp?: string;
  pl?: TurnPlace;
  pc?: TurnPostCard;
  sc?: TurnStockChart[];
  wc?: TurnWeatherChart[];
  wg?: TurnWidget[];
  dt?: 1;
  sh?: TurnShell;
  err?: string;
}

export interface TurnShell {
  s: string;
  w: string;
  to?: string;
  x?: number;
  k?: 1;
}

const STEP_TITLE_MAX = 60;

export function readStepTitle(meta: Pick<TurnMeta, 'st'> | undefined): string | null {
  const title: unknown = meta?.st;
  return typeof title === 'string' ? cleanRecap(title, STEP_TITLE_MAX) || null : null;
}

const TURN_FAILURE_MAX = 600;

export function readTurnFailure(meta: Pick<TurnMeta, 'err'> | undefined): string | null {
  const reason: unknown = meta?.err;
  if (typeof reason !== 'string') return null;
  return [...reason.trim()].slice(0, TURN_FAILURE_MAX).join('');
}

export function isFailedTurn(turn: Pick<ConversationTurn, 'response' | 'meta'>): boolean {
  return !turn.response.trim() && readTurnFailure(turn.meta) !== null;
}

export function threadTurnCount(turns: readonly ConversationTurn[]): number {
  return turns.reduce((count, turn) => count + (isFailedTurn(turn) ? 0 : 1), 0);
}

const MAX_TURN_FILES = 20;

export function readTurnXPost(meta: TurnMeta | undefined): string | null {
  const raw: unknown = meta?.xp;
  if (typeof raw !== 'string') return null;
  const post = parseXMediaInput(raw.trim());
  return post && !post.prompt && !isStoryLink(post) ? post.url : null;
}

export function readTurnPlace(meta: TurnMeta | undefined): { link: string; actions: PlaceAction[] } | null {
  return readPlaceButtons(meta?.pl);
}

export function readTurnFiles(meta: TurnMeta | undefined): string[] {
  return absolutePaths(meta?.fl);
}

export function revealTargets(files: readonly string[]): string[] {
  const seen = new Set<string>();
  return files.filter((file) => {
    const folder = file.replace(/[\\/][^\\/]*$/, '');
    if (seen.has(folder)) return false;
    seen.add(folder);
    return true;
  });
}

export function readTurnMedia(meta: TurnMeta | undefined): string[] {
  return absolutePaths(meta?.mv);
}

function absolutePaths(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((f): f is string => typeof f === 'string' && isLocalFilePath(f))
    .slice(0, MAX_TURN_FILES);
}

export interface TurnAttachment {
  name: string;
  path?: string;
}

export function readTurnAttachments(meta: Pick<TurnMeta, 'a' | 'af'> | undefined): TurnAttachment[] {
  const names: unknown = meta?.a;
  if (!Array.isArray(names)) return [];
  const files: unknown = meta?.af;
  const paths: unknown[] = Array.isArray(files) ? files : [];
  return names.flatMap((name: unknown, index): TurnAttachment[] => {
    if (typeof name !== 'string' || !name) return [];
    const [file] = absolutePaths([paths[index]]);
    return [file ? { name, path: file } : { name }];
  });
}

export interface TurnButton {
  l: string;
  i: string;
  p?: string;
}

const MAX_TURN_BUTTONS = 12;

function isYoutubeListLine(line: string): boolean {
  const [command, link, ...more] = line.split(' ');
  if (command !== `/${YTDL_CHAT_FLOW_ID}` || !link || more.length > 0) return false;
  return strictYoutubeVideoId(link) !== null || parseYoutubeSearchUrl(link) !== null;
}

export function readTurnButtons(meta: TurnMeta | undefined): TurnButton[] {
  const raw: unknown = meta?.bt;
  const command = (meta?.c ?? '').trim();
  if (!Array.isArray(raw) || !command) return [];
  const allowed = turnButtonCommands(command).map((c) => `/${c}`);
  const agentTurn = command === BUILTIN_AGENT_COMMAND || Boolean(meta?.r);
  return raw
    .filter((b): b is TurnButton => Boolean(b) && typeof (b as TurnButton).l === 'string' && typeof (b as TurnButton).i === 'string')
    .filter((b) => b.l.trim() && (allowed.some((own) => b.i.trim() === own || b.i.trim().startsWith(`${own} `)) || (agentTurn && isYoutubeListLine(b.i.trim()))))
    .slice(0, MAX_TURN_BUTTONS)
    .map((b) => {
      const [picture] = absolutePaths([b.p]);
      return { l: b.l, i: b.i, ...(picture && turnMediaKind(picture) === 'image' ? { p: picture } : {}) };
    });
}

export interface TurnTranslation {
  to: string;
  text: string;
  h: string;
  by: 'ai' | 'opencc' | 'microsoft';
  p?: string;
  at: string;
  unmatched?: true;
}

export function promptAsSent(turn: ConversationTurn): string {
  const sent: unknown = turn.meta.sent;
  return typeof sent === 'string' && sent.trim() ? sent : turn.prompt;
}

export function attachmentMetaNames(paths: readonly string[]): string[] {
  return paths
    .map((entry) => (entry.split(/[\\/]/).pop() ?? '').replace(/-->/g, '--').trim())
    .filter(Boolean);
}

export interface ConversationTurn {
  prompt: string;
  response: string;
  meta: TurnMeta;
}

export function latestTurnProvider(turns: readonly ConversationTurn[]): string | null {
  for (let i = turns.length - 1; i >= 0; i--) {
    const provider: unknown = turns[i].meta.p;
    if (typeof provider === 'string' && provider.trim()) return provider.trim();
  }
  return null;
}
