import type { BlockedRefresh, SiteDownloadHooks } from '../../downloader/downloadVideo';
import type { CookieSource } from '../../downloader/siteCookies';
import type { FetchLimit } from '../../downloader/streamTypes';
import type { YtdlDownloadResult } from '../../youtubeDownload';
import type { SizeLimit, YtdlChoice, YtdlDestination, YtdlPick, YtdlProgressSample } from '../../../shared/ytdl';
import type { VideoRef } from '../../../shared/linkSites/types';
import type { FlowButton } from '../../../shared/types';
import type { VideoSeries } from '../../../shared/videoEpisodes';
import type { ReadAccess } from './readAccess';
import type { SubtitleCue } from './srt';

export interface TimedSubtitles {
  language: string;
  auto: boolean;
  cues: SubtitleCue[];
}

export interface TranscriptWants {
  viewerWords?: boolean;
}

export interface StandInWords {
  text: string;
  note: string;
}

export interface VideoInfo {
  ref: VideoRef;
  title: string;
  channel: string;
  durationS: number;
  cover: string;
  summary: boolean;
  summaryNeedsSignIn?: boolean;
  summaryFromViewers?: true;
  subtitlesUnread?: true;
  partial?: true;
  noSound?: true;
  part?: { index: number; total: number };
  subtitles?(signal?: AbortSignal, language?: string): Promise<TimedSubtitles>;
  subtitleLanguages?: ReadonlyArray<{ language: string; name: string }>;
  series?: VideoSeries;
  choices(destination: YtdlDestination, includeSmall?: boolean, limitBytes?: SizeLimit): YtdlChoice[];
}

export interface SelfDownloadRequest {
  info: VideoInfo;
  pick: YtdlPick;
  destination: YtdlDestination;
  jobDir: string;
  signal?: AbortSignal;
  fetchLimit?: FetchLimit;
  onProgress?: (sample: YtdlProgressSample) => void;
  onPostprocess?: () => void;
  onLog?: (line: string) => void;
}

export interface DirectDownloadRequest extends SelfDownloadRequest {
  lowAudio?: boolean;
}

export type VideoReadAccess = Pick<ReadAccess, 'signIn'> & Partial<Pick<ReadAccess, 'interactive'>>;

export interface VideoSiteBase {
  info(ref: VideoRef, signal?: AbortSignal, access?: VideoReadAccess): Promise<VideoInfo>;
  transcript?(
    ref: VideoRef,
    signal?: AbortSignal,
    access?: Pick<ReadAccess, 'signIn'>,
    wants?: TranscriptWants,
  ): Promise<string | StandInWords | null>;
  chatCover?(info: VideoInfo): Promise<string>;
  open?(ref: VideoRef): Promise<string>;
  search?(ref: VideoRef, signal?: AbortSignal, access?: Pick<ReadAccess, 'signIn'>): Promise<VideoSearchResult[]>;
  searchList?(ref: VideoRef, plain: boolean, signal?: AbortSignal, access?: VideoReadAccess): Promise<VideoSearchList | null>;
}

export interface VideoSearchList {
  text: string;
  buttons: FlowButton[];
}

export interface VideoSearchResult {
  url: string;
  title: string;
}

export interface YtdlpVideoSite extends VideoSiteBase, Omit<SiteDownloadHooks, 'refreshBlocked'> {
  downloadArgs(ref: VideoRef, quality: YtdlPick, destination: YtdlDestination, lowAudio?: boolean): readonly string[];
  directDownload?(request: DirectDownloadRequest): Promise<YtdlDownloadResult>;
  fallbackDownload?(request: DirectDownloadRequest): Promise<YtdlDownloadResult>;
  download?: never;
  cookies?: CookieSource;
  refreshBlocked?(ref: VideoRef, signal?: AbortSignal): Promise<BlockedRefresh>;
}

export interface SelfDownloadVideoSite extends VideoSiteBase {
  download(request: SelfDownloadRequest): Promise<YtdlDownloadResult>;
  downloadArgs?: never;
  directDownload?: never;
  fallbackDownload?: never;
  cookies?: never;
  classify?: never;
  mask?: never;
  refreshBlocked?: never;
}

export type VideoSite = YtdlpVideoSite | SelfDownloadVideoSite;
