import type { PostSiteId, StickerSiteId, VideoSiteId } from './types';

export interface PostIds {
  forward: string;
  analyze: string;
  audio: string;
  desktopPost: string;
  desktopSave: string;
  desktopAnalyze: string;
  desktopAudio: string;
  cmdForward: string;
  cmdAnalyze: string;
  cmdAudio: string;
}

export interface VideoIds {
  menu: string;
  desktopMenu: string;
  cmdMenu: string;
}

const POST_OVERRIDES: Partial<Record<PostSiteId, Partial<PostIds>>> = { x: { cmdForward: 'x' } };
const VIDEO_OVERRIDES: Partial<Record<VideoSiteId, Partial<VideoIds>>> = {
  youtube: { menu: 'builtin-ytdl', desktopMenu: 'builtin-ytdl-chat', cmdMenu: 'ytdl' },
};

export function postIds(site: PostSiteId): PostIds {
  return {
    forward: `builtin-${site}-forward`,
    analyze: `builtin-${site}-analyze`,
    audio: `builtin-${site}-mp3`,
    desktopPost: `builtin-${site}-post`,
    desktopSave: `builtin-${site}-save`,
    desktopAnalyze: `builtin-${site}-analyze-chat`,
    desktopAudio: `builtin-${site}-mp3-chat`,
    cmdForward: `${site}-forward`,
    cmdAnalyze: `${site}-analyze`,
    cmdAudio: `${site}-mp3`,
    ...POST_OVERRIDES[site],
  };
}

export function videoIds(site: VideoSiteId): VideoIds {
  return {
    menu: `builtin-${site}-menu`,
    desktopMenu: `builtin-${site}-menu-chat`,
    cmdMenu: `${site}-menu`,
    ...VIDEO_OVERRIDES[site],
  };
}

export interface StickerIds {
  menu: string;
  desktopMenu: string;
  cmdMenu: string;
}

export function stickerIds(site: StickerSiteId): StickerIds {
  return {
    menu: `builtin-${site}-menu`,
    desktopMenu: `builtin-${site}-menu-chat`,
    cmdMenu: `${site}-menu`,
  };
}

const X_IDS = postIds('x');
const YOUTUBE_IDS = videoIds('youtube');

export const X_FORWARD_FLOW_ID = X_IDS.forward;
export const YTDL_FLOW_ID = YOUTUBE_IDS.menu;
export const X_ANALYZE_FLOW_ID = X_IDS.analyze;
export const X_POST_FLOW_ID = X_IDS.desktopPost;
export const X_SAVE_FLOW_ID = X_IDS.desktopSave;
export const YTDL_CHAT_FLOW_ID = YOUTUBE_IDS.desktopMenu;
export const X_ANALYZE_CHAT_FLOW_ID = X_IDS.desktopAnalyze;
