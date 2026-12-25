import { sendLog } from '../../helpers';
import { getLangCache, t } from '../../i18n';
import { getYtdlToolsState } from '../../youtubeDownload';
import {
  DOWNLOAD_MENU, OPEN_TITLE, formatButtonLinks, buildVideoEntryButtons, episodesPick, buildYtdlButtons,
  exceedsLimit, formatDuration, formatFlowButtons, formatLimit, isChatDestination, mp3Choice, parseVideoInput,
  previewQuality, ytdlDownloadReady, ytdlSizeList,
} from '../../../shared/ytdl';
import type { SizeLimit, YtdlMenuLabels } from '../../../shared/ytdl';
import {
  isSearchLink, siteLabel, videoOpens, videoHasSubtitles, videoHasSummary, videoIsAudioOnly, videoIsWordsOnly,
} from '../../../shared/linkSites/rows';
import { siteChangedAt } from '../../../shared/linkSites/siteChanged';
import type { StepProgress } from '../../../shared/stepProgress';
import { countDownloadFailure } from '../../downloader/usage';
import { FlowUserError } from '../userError';
import { readAccessOf } from './readAccess';
import { VIDEO_SITES, pausesForYtdlp } from './videoSites';
import type { VideoInfo } from './videoSites';
import type { VideoRef, VideoSiteId } from '../../../shared/linkSites/types';
import { choicesWithinCap, downloadLimitBytes, menuChoicesWithinCap, ytdlAccessFor } from './ytdlAccess';
import { episodesMenu, seriesNavButtons } from './videoEpisodesMenu';
import { searchHandover, searchMenu, searchTurnedDown } from './videoSearchMenu';
import type { FlowButton } from '../../../shared/types';
import { resolveYtdlDestination, readVideo, isPlaylist, withReadingNotice, qualityList, briefly } from './ytdlRead';

function failedEnvelope(): string {
  return JSON.stringify({
    output: '', url: '', videoId: '', title: '', channel: '', duration: '', image: '', quality: '',
    download: '', buttons: '', buttonLinks: '', available: '', downloadReady: '0', notice: '', isFailed: '1',
  });
}

function downloadsPaused(site: VideoSiteId): boolean {
  return pausesForYtdlp(site) && Boolean(siteChangedAt(getYtdlToolsState(), site));
}

function menuNotice(
  site: VideoSiteId,
  offers: { summary: boolean; subtitles: boolean; needsSignIn: boolean; fromViewers: boolean },
  downloadReady: boolean,
  hint: string,
  hiddenOverCap: SizeLimit,
  scope: { inList: boolean; part?: VideoInfo['part'] },
): string {
  const strings = getLangCache();
  const lines: string[] = [];
  if (scope.inList) lines.push(t(strings, 'ytdl.notice.playlistOne'));
  if (scope.part) lines.push(t(strings, 'ytdl.notice.part', { part: String(scope.part.index), total: String(scope.part.total) }));
  if (hint === 'ambiguous2k') lines.push(t(strings, 'ytdl.notice.ambiguous2k'));
  if (offers.needsSignIn) lines.push(t(strings, 'ytdl.notice.summaryNeedsSignIn', { site: siteLabel(site) }));
  if (offers.fromViewers) lines.push(t(strings, 'ytdl.notice.summaryFromViewers'));
  if (downloadReady && hiddenOverCap !== null) lines.push(t(strings, 'ytdl.notice.overCap', { limit: formatLimit(hiddenOverCap) }));
  if (!downloadReady) {
    lines.push(downloadsPaused(site)
      ? t(strings, 'ytdl.notice.youtubeChanged', { site: siteLabel(site) })
      : t(strings, 'ytdl.notice.toolsMissing'));
    if (offers.summary) {
      lines.push(t(strings, offers.subtitles ? 'ytdl.notice.summaryAndSubtitlesStillWork' : 'ytdl.notice.summaryStillWorks'));
    } else if (offers.subtitles) {
      lines.push(t(strings, 'ytdl.notice.subtitlesStillWork'));
    }
  }
  return lines.join('\n');
}

export async function execYoutubeInfo(
  config: Record<string, string>,
  signal?: AbortSignal,
  onProgress?: (progress: StepProgress) => void,
): Promise<string> {
  const failSoft = config.emitFailFlag === 'true';
  try {
    return await youtubeInfo(config, signal, briefly(config, onProgress));
  } catch (err) {
    const ref = parseVideoInput(config.input ?? '')?.ref;
    const site = ref?.site;
    if (!isPlaylist(ref) && !isSearchLink(ref)) countDownloadFailure(site, err, signal);
    if (!failSoft || signal?.aborted) throw err;
    sendLog(`⚠️ [${site ? siteLabel(site) : 'Video'}] ${err instanceof Error ? err.message : String(err)}`);
    return failedEnvelope();
  }
}

async function youtubeInfo(
  config: Record<string, string>,
  signal: AbortSignal | undefined,
  onProgress: ((progress: StepProgress) => void) | undefined,
): Promise<string> {
  const input = parseVideoInput(config.input ?? '');
  if (!input) {
    throw new FlowUserError('flow.error.ytdlNotYoutube', {}, 'The input has no video link');
  }
  if (isSearchLink(input.ref)) return searchAnswer(input.ref, config, signal, onProgress);
  if (input.quality === OPEN_TITLE) return openAnswer(input.ref, config);
  const info = await readVideo(input.ref, config, signal, onProgress, !input.quality || input.quality === 'summary');
  const site = info.ref.site;
  const url = info.ref.url;
  const compact = config.__triggerPlatform === 'telegram' || config.__triggerPlatform === 'line';
  const episodes = episodesPick(input.quality);
  if (episodes && info.series) return episodesAnswer(info, input.quality, episodesMenu(url, info.series, episodes, compact));
  const destination = resolveYtdlDestination(config.destination, config.__triggerPlatform);
  const access = await ytdlAccessFor(config);
  const limit = downloadLimitBytes(access, destination);
  const allChoices = info.choices(destination, true, limit);
  const choices = menuChoicesWithinCap(info.choices(destination, false, limit), allChoices, access, limit);
  const mp3 = mp3Choice(info.durationS, destination);
  const wordsOnly = videoIsWordsOnly(site);
  const silent = info.noSound === true;
  const audio = wordsOnly || silent || (access.capped && exceedsLimit(mp3, limit)) ? null : mp3;
  const downloadReady = wordsOnly || ytdlDownloadReady(getYtdlToolsState(), site, pausesForYtdlp(site));
  const strings = getLangCache();
  const duration = formatDuration(info.durationS);
  const summary = videoHasSummary(site) && info.summary;
  const subtitles = videoHasSubtitles(site) && info.subtitles !== undefined;
  const languages = subtitles ? info.subtitleLanguages ?? [] : [];
  const preview = !input.quality && access.preview && isChatDestination(destination) && downloadReady && !videoIsAudioOnly(site)
    ? previewQuality(allChoices, info.durationS, limit)
    : null;
  const menu = menuStage(input.quality, info.partial === true);
  const labels: YtdlMenuLabels = {
    ...(summary && menu === 'full' ? { analyze: t(strings, 'ytdl.menu.analyze') } : {}),
    ...(subtitles ? { subtitles: t(strings, compact ? 'ytdl.menu.subtitlesShort' : 'ytdl.menu.subtitles') } : {}),
    ...(languages.length > 0
      ? {
        subtitleLanguages: languages.slice(0, SUBTITLE_LANGUAGE_BUTTONS)
          .map(({ language, name }) => ({ language, label: t(strings, 'ytdl.menu.subtitlesIn', { language: name }) })),
      }
      : {}),
    ...(menu === 'full' && info.series ? { seriesButtons: seriesNavButtons(url, info.series) } : {}),
    ...(menu === 'full' && videoOpens(site)
      ? { openButton: { label: t(strings, 'ytdl.menu.open', { site: siteLabel(site) }), input: `${url} ${OPEN_TITLE}`, url } }
      : {}),
    size: t(strings, 'ytdl.menu.size'),
    sizeSavedOnly: t(strings, 'ytdl.menu.sizeSavedOnly'),
    unknownSize: t(strings, 'ytdl.menu.unknownSize'),
  };
  const downloads = downloadReady || subtitles;
  const buttons = menu === 'entry'
    ? buildVideoEntryButtons(url, {
      ...(summary ? { analyze: t(strings, 'ytdl.menu.analyze') } : {}),
      ...(downloads ? { download: t(strings, 'ytdl.menu.download') } : {}),
    })
    : buildYtdlButtons(url, choices, limit, labels, downloadReady, audio, compact);
  const sizedAudio = downloadReady ? audio : null;
  const qualityLine = menu === 'entry'
    ? ''
    : compact
      ? (choices.length > 0 || sizedAudio ? t(strings, 'ytdl.info.sizes', { list: ytdlSizeList(choices, sizedAudio, limit, labels) }) : '')
      : (choices.length > 0 ? t(strings, 'ytdl.info.qualities', { list: qualityList(choices) }) : '');
  const byline = [info.channel, duration].filter(Boolean).join(' · ');
  const languageLine = menu === 'entry' || languages.length === 0
    ? ''
    : t(strings, 'ytdl.info.subtitleLanguages', {
      list: languages.map(({ language, name }) => `${name} ${language}`).join(', '),
      example: `srt:${languages.at(-1)?.language ?? ''}`,
    });
  const needsSignIn = !input.quality && videoHasSummary(site) && info.summaryNeedsSignIn === true;
  const fromViewers = !input.quality && summary && info.summaryFromViewers === true;
  const hidden = choicesWithinCap(allChoices, access, limit).length < allChoices.length || (audio === null && !wordsOnly && !silent);
  const notice = menuNotice(
    site, { summary: summary && menu !== 'download', subtitles, needsSignIn, fromViewers }, downloadReady, input.hint,
    hidden && menu !== 'entry' ? limit : null,
    { inList: input.ref.inList === true, part: info.part },
  );
  const text = [
    info.title,
    byline,
    qualityLine,
    languageLine,
    notice,
  ].filter(Boolean).join('\n');
  const replaceLink = !input.quality && config.__triggerPlatform === 'telegram';
  const link = replaceLink ? url : '';
  const previewLabel = preview === null ? '' : allChoices.find((c) => c.quality === preview)?.label ?? `${preview}p`;
  const previewCaption = preview === null
    ? ''
    : [info.title, byline, link, t(strings, 'ytdl.preview.caption', { quality: previewLabel }), qualityLine, notice].filter(Boolean).join('\n');
  const botText = [info.title, byline, link, qualityLine, languageLine, notice].filter(Boolean).join('\n');
  const pickButtons = menu === '' && config.__triggerPlatform === 'telegram'
    ? buildYtdlButtons(url, [], limit, { ...labels, ...(summary ? { analyze: t(strings, 'ytdl.menu.analyze') } : {}) }, downloadReady, audio, compact)
    : [];
  const cover = config.cover === 'true' && !input.quality ? (await VIDEO_SITES[site].chatCover?.(info)) ?? '' : '';
  return JSON.stringify({
    output: text,
    chatMedia: cover,
    url,
    videoId: info.ref.id,
    title: info.title,
    channel: info.channel,
    duration,
    image: info.cover,
    menuImage: input.quality ? '' : info.cover,
    quality: input.quality,
    pick: menu ? '' : input.quality,
    download: menu || input.quality === 'summary' ? '' : input.quality,
    preview: preview === null ? '' : String(preview),
    previewCaption,
    botText,
    replaceLink: replaceLink ? '1' : '',
    replaceList: '',
    buttons: formatFlowButtons(buttons),
    buttonLinks: formatButtonLinks(buttons),
    pickButtons: formatFlowButtons(pickButtons),
    available: choices.map((c) => String(c.quality)).join(','),
    downloadReady: downloadReady ? '1' : '0',
    toolsMissing: !downloadReady && !downloadsPaused(site) ? '1' : '',
    notice,
    isFailed: '0',
  });
}

interface PlainAnswerDetails {
  title: string;
  channel: string;
  duration: string;
  image: string;
  toAgent?: string;
  replaceList?: string;
}

function plainAnswer(ref: VideoRef, quality: string, text: string, buttons: readonly FlowButton[], details: PlainAnswerDetails): string {
  return JSON.stringify({
    output: text, chatMedia: '', url: ref.url, videoId: ref.id, replaceList: '', ...details, menuImage: '', quality, pick: '', download: '',
    preview: '', previewCaption: '', botText: text, replaceLink: '', buttons: formatFlowButtons(buttons), buttonLinks: '', pickButtons: '',
    available: '', downloadReady: '1', notice: '', isFailed: '0',
  });
}

function episodesAnswer(info: VideoInfo, quality: string, menu: { text: string; buttons: FlowButton[] }): string {
  return plainAnswer(info.ref, quality, menu.text, menu.buttons, {
    title: info.title, channel: info.channel, duration: formatDuration(info.durationS), image: info.cover,
  });
}

async function searchAnswer(
  ref: VideoRef,
  config: Readonly<Record<string, string>>,
  signal: AbortSignal | undefined,
  onProgress: ((progress: StepProgress) => void) | undefined,
): Promise<string> {
  const { search, searchList } = VIDEO_SITES[ref.site];
  const { signIn, interactive } = readAccessOf(config);
  if (searchList) {
    const plain = config.__triggerPlatform === 'line' || config.__triggerPlatform === 'lineSelf';
    const list = searchTurnedDown(ref)
      ? null
      : await withReadingNotice(ref.site, onProgress, () => searchList(ref, plain, signal, { signIn, interactive }));
    const { text, buttons } = list ?? searchMenu(ref, [], false);
    return plainAnswer(ref, '', text, buttons, {
      title: '', channel: '', duration: '', image: '', replaceList: list ? '1' : '', toAgent: list ? '' : searchHandover(ref, config.input ?? ''),
    });
  }
  if (!search) throw new FlowUserError('flow.error.ytdlNotYoutube', {}, `${siteLabel(ref.site)} has no search to read`);
  const found = searchTurnedDown(ref)
    ? []
    : await withReadingNotice(ref.site, onProgress, () => search(ref, signal, { signIn }));
  const compact = config.__triggerPlatform === 'telegram' || config.__triggerPlatform === 'line';
  const menu = searchMenu(ref, found, compact);
  return plainAnswer(ref, '', menu.text, menu.buttons, {
    title: '', channel: '', duration: '', image: '', toAgent: found.length > 0 ? '' : searchHandover(ref, config.input ?? ''),
  });
}

async function openAnswer(ref: VideoRef, config: Readonly<Record<string, string>>): Promise<string> {
  const open = VIDEO_SITES[ref.site].open;
  const site = siteLabel(ref.site);
  const text = open && readAccessOf(config).interactive
    ? t(getLangCache(), 'ytdl.open.opened', { site, browser: await open(ref) })
    : ref.url;
  return plainAnswer(ref, OPEN_TITLE, text, [], { title: '', channel: '', duration: '', image: '' });
}

const SUBTITLE_LANGUAGE_BUTTONS = 8;

function menuStage(quality: string, partial: boolean): '' | 'entry' | 'full' | 'download' {
  if (quality === DOWNLOAD_MENU) return 'download';
  if (episodesPick(quality)) return partial ? 'entry' : 'full';
  if (quality) return '';
  return partial ? 'entry' : 'full';
}
