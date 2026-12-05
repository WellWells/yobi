import type { FlowDefinition } from '../types';
import { isVideoMenuMatch, parseQualityToken } from '../ytdl';
import {
  postAnalyzeChatFlow, postAnalyzeFlow, postAudioChatFlow, postAudioFlow, postForwardFlow, postSaveFlow, postViewFlow,
} from '../builtin/postFlows';
import { youtubeSummaryPrompt } from '../builtin/prompts';
import { stickerMenuChatFlow, stickerMenuFlow } from '../builtin/stickerFlows';
import { videoMenuChatFlow, videoMenuFlow } from '../builtin/videoFlows';
import { isStickerMenuMatch } from '../stickerStore';
import { postIds, stickerIds, videoIds } from './ids';
import { LINK_SITE_ROWS, isListLink, isSearchLink, matchLink, matchPostLink, rowById } from './rows';
import type { LinkRef, LinkSiteId, LinkSiteRow, PostRow, StickerRow, VideoRow } from './types';
import type { LinkSiteFilter } from '../linkRecognition';

export { LINK_SITE_ROWS, matchLink, matchPostLink, rowById };

export interface BuiltinBuildContext {
  t(key: string, vars?: Record<string, string>): string;
  locale: string;
  summaryTemplate(story?: boolean): string;
}

export type BuiltinSurface = 'bot' | 'desktop';
export type BuiltinAction = 'forward' | 'analyze' | 'audio' | 'post' | 'save' | 'analyzeChat' | 'audioChat' | 'menu' | 'menuChat';

export interface BuiltinEntry {
  id: string;
  site: LinkSiteId;
  action: BuiltinAction;
  surface: BuiltinSurface;
  command: string;
  build(ctx: BuiltinBuildContext): FlowDefinition;
}

function postEntries(row: PostRow): BuiltinEntry[] {
  const site = row.id;
  const ids = postIds(site);
  const vars = { site: row.label };
  const style = row.pushes ? 'pushes' : 'replies';
  return [
    {
      id: ids.forward, site, action: 'forward', surface: 'bot', command: ids.cmdForward,
      build: (ctx) => postForwardFlow(ids, ctx.t('flow.builtin.post.forward', vars), ctx.t('x.analyze.button')),
    },
    {
      id: ids.analyze, site, action: 'analyze', surface: 'bot', command: ids.cmdAnalyze,
      build: (ctx) => postAnalyzeFlow(ids, ctx.t('flow.builtin.post.analyze', vars), ctx.locale, style, row.analysisReplies),
    },
    {
      id: ids.desktopPost, site, action: 'post', surface: 'desktop', command: ids.desktopPost,
      build: (ctx) => postViewFlow(ids, ctx.t('flow.builtin.post.post', vars)),
    },
    {
      id: ids.desktopSave, site, action: 'save', surface: 'desktop', command: ids.desktopSave,
      build: (ctx) => postSaveFlow(ids, ctx.t('flow.builtin.post.save', vars)),
    },
    {
      id: ids.desktopAnalyze, site, action: 'analyzeChat', surface: 'desktop', command: ids.desktopAnalyze,
      build: (ctx) => postAnalyzeChatFlow(ids, ctx.t('flow.builtin.post.analyzeChat', vars), ctx.locale, style, row.analysisReplies),
    },
    {
      id: ids.audio, site, action: 'audio', surface: 'bot', command: ids.cmdAudio,
      build: (ctx) => postAudioFlow(ids, ctx.t('flow.builtin.post.mp3', vars)),
    },
    {
      id: ids.desktopAudio, site, action: 'audioChat', surface: 'desktop', command: ids.desktopAudio,
      build: (ctx) => postAudioChatFlow(ids, ctx.t('flow.builtin.post.mp3', vars)),
    },
  ];
}

function videoEntries(row: VideoRow): BuiltinEntry[] {
  const site = row.id;
  const ids = videoIds(site);
  const vars = { site: row.label };
  const summary = (ctx: BuiltinBuildContext): string | null => (row.summary ? youtubeSummaryPrompt(ctx.summaryTemplate(row.story === true)) : null);
  return [
    {
      id: ids.menu, site, action: 'menu', surface: 'bot', command: ids.cmdMenu,
      build: (ctx) => videoMenuFlow(ids, ctx.t('flow.builtin.video.menu', vars), summary(ctx)),
    },
    {
      id: ids.desktopMenu, site, action: 'menuChat', surface: 'desktop', command: ids.desktopMenu,
      build: (ctx) => videoMenuChatFlow(ids, ctx.t('flow.builtin.video.menu', vars), summary(ctx)),
    },
  ];
}

function stickerEntries(row: StickerRow): BuiltinEntry[] {
  const site = row.id;
  const ids = stickerIds(site);
  const vars = { site: row.label };
  return [
    {
      id: ids.menu, site, action: 'menu', surface: 'bot', command: ids.cmdMenu,
      build: (ctx) => stickerMenuFlow(ids, ctx.t('flow.builtin.sticker.menu', vars)),
    },
    {
      id: ids.desktopMenu, site, action: 'menuChat', surface: 'desktop', command: ids.desktopMenu,
      build: (ctx) => stickerMenuChatFlow(ids, ctx.t('flow.builtin.sticker.menu', vars)),
    },
  ];
}

function entriesOf(row: LinkSiteRow): BuiltinEntry[] {
  if (row.shape === 'post') return postEntries(row);
  return row.shape === 'video' ? videoEntries(row) : stickerEntries(row);
}

export const BUILTIN_ENTRIES: readonly BuiltinEntry[] = LINK_SITE_ROWS.flatMap(entriesOf);

const BY_ID = new Map(BUILTIN_ENTRIES.map((entry) => [entry.id, entry]));

export function builtinById(flowId: string): BuiltinEntry | undefined {
  return BY_ID.get(flowId);
}

export function isBuiltinFlowId(flowId: string): boolean {
  return BY_ID.has(flowId);
}

export function isDesktopBuiltinFlowId(flowId: string): boolean {
  return builtinById(flowId)?.surface === 'desktop';
}

function entryFor(site: LinkSiteId, action: BuiltinAction): BuiltinEntry | null {
  return BUILTIN_ENTRIES.find((e) => e.site === site && e.action === action) ?? null;
}

export function siteActionId(site: LinkSiteId, action: BuiltinAction): string | null {
  return entryFor(site, action)?.id ?? null;
}

export function canonicalBuiltin(id: string, input: string): string {
  const entry = builtinById(id);
  if (!entry) return id;
  const match = matchPostLink(input);
  if (!match || rowById(entry.site)?.shape !== 'post' || match.ref.site === entry.site) return id;
  return entryFor(match.ref.site, entry.action)?.id ?? id;
}

const ANALYZE_WORD = 'analyze';

function isAnalyzeWord(prompt: string): boolean {
  return prompt.trim().toLowerCase() === ANALYZE_WORD;
}

export function xAnalyzeInput(link: string): string {
  return `${link} ${ANALYZE_WORD}`;
}

function isMp3Word(prompt: string): boolean {
  return parseQualityToken(prompt) === 'mp3';
}

export function postAudioInput(link: string): string {
  return `${link} mp3`;
}

const ACTIONS: Record<BuiltinSurface, { forward: BuiltinAction; analyze: BuiltinAction; audio: BuiltinAction; menu: BuiltinAction }> = {
  bot: { forward: 'forward', analyze: 'analyze', audio: 'audio', menu: 'menu' },
  desktop: { forward: 'post', analyze: 'analyzeChat', audio: 'audioChat', menu: 'menuChat' },
};

function linkEntryFor(text: string, surface: BuiltinSurface, allows?: LinkSiteFilter): BuiltinEntry | null {
  const match = matchLink(text);
  if (!match) return null;
  if (allows && !allows(match.ref.site)) return null;
  const actions = ACTIONS[surface];
  if (match.ref.shape === 'video') return isVideoMenuMatch(match) ? entryFor(match.ref.site, actions.menu) : null;
  if (match.ref.shape === 'sticker') return isStickerMenuMatch(match) ? entryFor(match.ref.site, actions.menu) : null;
  if (!match.prompt) return entryFor(match.ref.site, actions.forward);
  if (isMp3Word(match.prompt)) return entryFor(match.ref.site, actions.audio);
  return isAnalyzeWord(match.prompt) ? entryFor(match.ref.site, actions.analyze) : null;
}

export function desktopLinkFlowFor(text: string, allows?: LinkSiteFilter): string | null {
  return linkEntryFor(text, 'desktop', allows)?.id ?? null;
}

export function desktopAnalyzeIdFor(link: string): string | null {
  const match = matchPostLink(link);
  return match ? siteActionId(match.ref.site, 'analyzeChat') : null;
}

export function turnButtonCommands(command: string): string[] {
  const entry = builtinById(command);
  if (entry?.action !== 'post') return [command];
  const offered = [entryFor(entry.site, 'save'), entryFor(entry.site, 'audioChat')];
  return [command, ...offered.flatMap((e) => (e ? [e.id] : []))];
}

export interface BuiltinLinkCommand {
  flowId: string;
  command: string;
  description: string;
  inputVariable: string;
  access: 'all';
  allowedUserIds: string[];
}

export function linkCommandFor(text: string, allows?: LinkSiteFilter): BuiltinLinkCommand | null {
  const entry = linkEntryFor(text, 'bot', allows);
  if (!entry) return null;
  return { flowId: entry.id, command: entry.command, description: '', inputVariable: 'input', access: 'all', allowedUserIds: [] };
}

function notOverheard(ref: LinkRef): boolean {
  return isListLink(ref) || isSearchLink(ref);
}

export function overheardLinkCommand(text: string, allows?: LinkSiteFilter): BuiltinLinkCommand | null {
  const whole = matchLink(text);
  if (!whole || notOverheard(whole.ref)) return null;
  return linkCommandFor(text, allows);
}
