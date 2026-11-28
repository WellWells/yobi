import { coverForChat } from '../../chatMedia';
import { config as appConfig } from '../../config';
import { sendLog } from '../../helpers';
import { withBrowserPage } from '../../externalBrowser/browserPage';
import { BrowserLaunchError } from '../../externalBrowser/browserProcess';
import { markNetflixSignedOut, netflixAccountStatus, netflixBrowser, netflixProfileDir } from '../../netflix/netflixBrowser';
import { netflixWatching, openNetflixTitle, watchingRefusal } from '../../netflix/netflixWatch';
import { NETFLIX_BLOCKED_URLS, NETFLIX_MANIFEST_HOOK, NETFLIX_PROFILES_URL, PAGE_PROFILE, PLAYER_TRACK_PROBE, SKIP_LEFT_PAGE, leavePageFor } from '../../netflix/netflixPage';
import { SitePageTimeout } from '../../sitePage';
import type { SitePage } from '../../sitePage';
import { errorText } from '../../../shared/errorText';
import { netflixWatchUrl } from '../../../shared/linkSites/netflixLinks';
import { isSearchLink, siteLabel } from '../../../shared/linkSites/rows';
import type { VideoSeries } from '../../../shared/videoEpisodes';
import type { VideoRef } from '../../../shared/linkSites/types';
import { FlowUserError } from '../userError';
import { obj } from './jsonPick';
import {
  cuesFromTtml, cuesText, defaultTrack, readManifest, readSearchResults, readSeries, readTitle, readableTracks, trackByTag, trackLabel, trackTag,
} from './netflixParse';
import type { NetflixManifest, NetflixSearchResult, NetflixSeries, NetflixTextTrack, NetflixTitle } from './netflixParse';
import type { SubtitleCue } from './srt';
import type { ReadAccess } from './readAccess';
import type { SelfDownloadVideoSite, TimedSubtitles, VideoInfo, VideoSearchResult } from './videoSiteTypes';

/*
 * A Netflix title's words: the subtitle tracks Netflix hands its player for the account, and one
 * track's timed text. Read in the user's own browser on Yobi's profile folder for it
 * (`netflixBrowser.ts`): Netflix's player needs a DRM module Yobi's Electron lacks. The title's
 * player page is opened in a window off the screen, the manifest the player parses is kept
 * (`NETFLIX_MANIFEST_HOOK`), and a track's file is fetched from what it lists. Nothing is set:
 * no track is switched and no setting of Netflix's changes, so only the tracks
 * the player was given are offered. Nothing of the video or sound is fetched: their requests are
 * refused (`NETFLIX_BLOCKED_URLS`). The subtitle files themselves are plain text.
 */

/** How long the player page gets to hand over its manifest: a first load, the profile screen included. */
const MANIFEST_WAIT_MS = 40_000;
/** How long the player gets to come up after its manifest, for the track it shows. */
const PLAYER_WAIT_MS = 5_000;

function site(): string {
  return siteLabel('netflix');
}

function needsSignIn(): FlowUserError {
  return new FlowUserError('flow.error.videoSubtitlesNeedSignIn', { site: site() }, 'Netflix is read only with the account signed in under Settings');
}

/**
 * The first lines of a probe of any signed-in Netflix page: `signedOut` on the sign-in page, and
 * on the profile screen the profile chosen at sign-in clicked once (`profileMissing` without it).
 */
function pageGate(profileId: string): string {
  return `${SKIP_LEFT_PAGE}
  var state = window.__yobiNetflix;
  if (/(^|\\/)(login|title)(\\/|$)/i.test(location.pathname)) return 'signedOut';
  var tiles = document.querySelectorAll('[data-uia^="profile-selector+tile-"]');
  if (tiles.length > 0) {
    var mine = document.querySelector('[data-uia="profile-selector+tile-' + ${JSON.stringify(profileId)} + '"]');
    if (!mine) return 'profileMissing';
    // A tile clicked before the page's scripts have taken it over does nothing (measured).
    if (document.readyState === 'complete' && state && !state.profilePicked) {
      state.profilePicked = true;
      mine.click();
    }
    return null;
  }`;
}

/** How many titles a search lists: each gets a button, and a menu holds twelve. */
export const SEARCH_RESULTS_MAX = 10;
/** How many polls in a row the search page must show no card before the search has found nothing. */
const SEARCH_EMPTY_POLLS = 3;

/**
 * The search page's state, polled until it says something: the sign-in page and the profile screen
 * as `readyProbe` reads them, `away:` on another page (the profile screen leaves the session on the
 * home page), else the cards as `{ cards: [{ href, title }] }`.
 * Each title is an `a[data-uia="standard-card"]` whose `href` is the search page with the title's
 * `jbv` and whose `aria-label` is its name, all of them there about 2 s after the page opens. A
 * search that finds nothing has no card and no `data-uia` at all under `search-page`, only the
 * site's sentence saying so: counted over a few polls, so results still loading are not "nothing".
 */
export function searchProbe(profileId: string): string {
  return `(() => {
  ${pageGate(profileId)}
  if (!/(^|\\/)search\\/?$/i.test(location.pathname)) return document.readyState === 'complete' ? 'away:' + location.pathname : null;
  var page = document.querySelector('[data-uia="search-page"]');
  if (!page || !state) return null;
  var cards = Array.prototype.slice.call(page.querySelectorAll('a[data-uia="standard-card"][href]'));
  if (cards.length > 0) {
    return JSON.stringify({ cards: cards.map(function (a) { return { href: a.getAttribute('href'), title: a.getAttribute('aria-label') || '' }; }) });
  }
  if (document.readyState !== 'complete' || page.querySelector('[data-uia]') || !page.querySelector('p, li')) {
    state.emptyPolls = 0;
    return null;
  }
  state.emptyPolls = (state.emptyPolls || 0) + 1;
  return state.emptyPolls >= ${SEARCH_EMPTY_POLLS} ? JSON.stringify({ cards: [] }) : null;
})()`;
}

/*
 * The page's state, polled until it says something. A signed-out session is sent to the sign-in
 * page. A session that has not chosen who is watching gets Netflix's profile screen: the profile
 * chosen at sign-in is clicked once, as a person would, when the page has loaded; a screen without
 * it is an error (the profile was deleted), never another profile. Netflix does not always ask: a
 * title's page that runs as another profile says so (`otherProfile`), before its manifest counts.
 * Then the player loads and its manifest arrives.
 */
export function readyProbe(profileId: string): string {
  return `(() => {
  ${pageGate(profileId)}
  var watching = /\\/watch\\//i.test(location.pathname);
  var who = watching ? ${PAGE_PROFILE} : null;
  if (who && who.id !== ${JSON.stringify(profileId)}) return 'otherProfile';
  // Only the title's player page: the home page's billboard player gets manifests too.
  if (watching && state && state.manifests.length > 0) return 'ready';
  if (document.readyState === 'complete' && !watching) return 'away:' + location.pathname;
  return null;
})()`;
}

/** A Netflix page has loaded far enough to be asked things: `signedOut` on the sign-in page, `page` anywhere else. */
const LANDED_PROBE = `(() => {
  if (!/(^|\\.)netflix\\.com$/i.test(location.hostname) || document.readyState === 'loading') return null;
  return /(^|\\/)(login|title)(\\/|$)/i.test(location.pathname) ? 'signedOut' : 'page';
})()`;

/** The manifests kept so far, cut to what `readManifest` reads. */
const MANIFESTS = `JSON.stringify(window.__yobiNetflix.manifests.map(function (m) {
  return {
    movieId: m.movieId,
    duration: m.duration,
    textTracks: m.textTracks.map(function (t) {
      return {
        id: t.id, language: t.language, languageDescription: t.languageDescription, rawTrackType: t.rawTrackType,
        rank: t.rank, isNoneTrack: t.isNoneTrack, isForcedNarrative: t.isForcedNarrative, downloadables: t.downloadables,
      };
    }),
  };
}))`;

/** The site's own details of a title id, asked from its page as the page asks: `{ status, body }`. */
function metadataScript(id: string): string {
  return `(async () => {
    try {
      var res = await fetch('/nq/website/memberapi/release/metadata?movieid=${id}', { credentials: 'include' });
      return JSON.stringify({ status: res.status, body: res.ok ? await res.json() : null });
    } catch (e) {
      return JSON.stringify({ status: 0, body: null });
    }
  })()`;
}

/** The first of a track's files that answers, as text; null when none does. */
function fetchFileScript(urls: readonly string[]): string {
  return `(async () => {
    var urls = ${JSON.stringify(urls)};
    for (var i = 0; i < urls.length; i++) {
      try {
        var res = await fetch(urls[i], { credentials: 'omit' });
        if (res.ok) return await res.text();
      } catch (e) {}
    }
    return null;
  })()`;
}

function parseJson(text: unknown): unknown {
  if (typeof text !== 'string') return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function pageManifests(page: SitePage): Promise<NetflixManifest[]> {
  const list = parseJson(await page.evaluate(MANIFESTS));
  return (Array.isArray(list) ? list : []).map(readManifest).filter((m): m is NetflixManifest => m !== null);
}

/** The manifest of the title that plays: the newest one for `movieId`, else the first the page got. */
function manifestOf(manifests: readonly NetflixManifest[], movieId: string): NetflixManifest | null {
  const own = movieId === '' ? [] : manifests.filter((m) => m.movieId === movieId);
  return own.at(-1) ?? manifests[0] ?? null;
}

/** The track the player shows: its id and tag, `off`, or null when the player could not be asked. */
export function readPlayerTrack(value: unknown): { id: string; tag: string } | 'off' | null {
  const parsed = parseJson(value);
  if (parsed === 'off') return 'off';
  const track = obj(parsed);
  return track && typeof track.id === 'string' ? { id: track.id, tag: typeof track.tag === 'string' ? track.tag : '' } : null;
}

function describePlayerTrack(track: ReturnType<typeof readPlayerTrack>): string {
  if (track === null) return 'unknown';
  return track === 'off' ? 'off' : track.tag || track.id;
}

/** What one read of a title's page gives. */
export interface NetflixRead {
  title: NetflixTitle;
  /** The tracks Netflix handed the player, the only ones Yobi reads. */
  tracks: NetflixTextTrack[];
  /** The track asked for and its cues; absent when the read asked for none. */
  words?: { track: NetflixTextTrack; cues: SubtitleCue[] };
  /** The series the title is an episode of, with where it sits; null for a film. */
  series: NetflixSeries | null;
}

/** Which track a read wants, of the readable tracks and the one the player shows; null leaves the read at the list. */
type TrackPick = (tracks: readonly NetflixTextTrack[], playerTrackId: string) => NetflixTextTrack | null;

/**
 * Waits for the player's manifest. The profile screen may leave the session on Netflix's home
 * page: the title's page is opened once more, and a page that leaves it again is given up on. A
 * title's page running as another profile sends the read to the profile screen, once, to pick the
 * one chosen at sign-in (a second time on the home page is allowed then); still another profile
 * after that is a failure, never a read as someone else.
 */
async function waitForManifest(page: SitePage, ref: VideoRef, profileId: string): Promise<void> {
  let reopened = 0;
  let switched = false;
  for (;;) {
    const state = String(await page.waitFor(readyProbe(profileId), MANIFEST_WAIT_MS));
    if (state === 'ready') return;
    if (state === 'signedOut') {
      markNetflixSignedOut();
      throw needsSignIn();
    }
    if (state === 'profileMissing') {
      throw new FlowUserError('flow.error.netflixProfileMissing', {}, 'The Netflix profile chosen at sign-in is no longer on the account');
    }
    if (state === 'otherProfile') {
      if (switched) throw new Error('Netflix kept another profile than the one chosen at sign-in');
      switched = true;
      sendLog('👤 [Netflix] The title opened as another profile; picking the one chosen at sign-in');
      await page.evaluate(leavePageFor(NETFLIX_PROFILES_URL)).catch(() => {});
      continue;
    }
    if (reopened >= (switched ? 2 : 1)) throw new Error(`Netflix did not open the title's player page (${state})`);
    reopened++;
    await page.evaluate(leavePageFor(ref.url)).catch(() => {});
  }
}

/** The track the player shows, asked until the player is up or `waitMs` has passed (null then). */
async function playerTrack(page: SitePage, waitMs: number): Promise<ReturnType<typeof readPlayerTrack>> {
  const until = Date.now() + waitMs;
  for (;;) {
    const track = readPlayerTrack(await page.evaluate(PLAYER_TRACK_PROBE));
    if (track || Date.now() >= until) return track;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

async function readPage(page: SitePage, ref: VideoRef, pick: TrackPick | null, profileId: string): Promise<NetflixRead> {
  if (String(await page.waitFor(LANDED_PROBE, MANIFEST_WAIT_MS)) === 'signedOut') {
    markNetflixSignedOut();
    throw needsSignIn();
  }
  // Asked before the player is waited for: a title Netflix does not have never gets a manifest.
  // Netflix answers a missing id with 404, or with 200 and no `video` (an empty object).
  const metadata = obj(parseJson(await page.evaluate(metadataScript(ref.id))));
  if (metadata?.status === 404 || (metadata?.status === 200 && !obj(obj(metadata.body)?.video))) {
    throw new FlowUserError('flow.error.videoNotFound', { site: site() }, `Netflix has no title ${ref.id} for this account`);
  }
  await waitForManifest(page, ref, profileId);
  const first = manifestOf(await pageManifests(page), '');
  if (!first) throw new Error('the player page gave no manifest');
  const named = readTitle(metadata?.body, first.movieId);
  const title: NetflixTitle = named
    ? { ...named, durationS: named.durationS || first.durationS }
    : { title: `Netflix ${ref.id}`, movieId: first.movieId, durationS: first.durationS, cover: '' };
  const manifest = manifestOf(await pageManifests(page), title.movieId) ?? first;
  const tracks = readableTracks(manifest.tracks);
  sendLog(`🎞️ [Netflix] ${ref.id}: ${manifest.tracks.length} subtitle tracks, files for ${tracks.map(trackTag).join(', ') || 'none'}`);
  const series = readSeries(metadata?.body, title.movieId);
  if (!pick) return { title, tracks, series };
  const before = await playerTrack(page, PLAYER_WAIT_MS);
  const track = pick(tracks, before && before !== 'off' ? before.id : '');
  if (!track) return { title, tracks, series };
  const xml = await page.evaluate(fetchFileScript(track.files));
  if (typeof xml !== 'string' || !xml) throw new Error(`the ${trackTag(track)} subtitle file did not answer`);
  // Logged both times to show the read left the player's track as it was.
  const after = await playerTrack(page, 0).catch(() => null);
  sendLog(`🎚️ [Netflix] The player showed ${describePlayerTrack(before)} before the read and ${describePlayerTrack(after)} after it`);
  return { title, tracks, series, words: { track, cues: cuesFromTtml(xml) } };
}

/** One read of a title's page in Yobi's browser (`inNetflixPage`). */
export async function readNetflix(ref: VideoRef, signal: AbortSignal | undefined, pick: TrackPick | null): Promise<NetflixRead> {
  // A search is a list of titles, never one to read.
  if (isSearchLink(ref)) throw new FlowUserError('flow.error.ytdlNotYoutube', {}, 'A Netflix search is not a title');
  // Netflix gives a second page no player while the person watches in Yobi's browser.
  if (netflixAccountStatus().loggedIn && netflixWatching()) throw watchingRefusal();
  return inNetflixPage(ref.url, signal, pick ? 'flow.error.subtitlesUnreadable' : 'flow.error.ytdlInfoUnreadable', 'title', (page, profileId) => readPage(page, ref, pick, profileId));
}

/** The search page read until it lists its titles (or says it has none), the profile screen answered on the way. */
async function readSearchPage(page: SitePage, url: string, profileId: string): Promise<NetflixSearchResult[]> {
  let reopened = false;
  for (;;) {
    const state = String(await page.waitFor(searchProbe(profileId), MANIFEST_WAIT_MS));
    if (state === 'signedOut') {
      markNetflixSignedOut();
      throw needsSignIn();
    }
    if (state === 'profileMissing') {
      throw new FlowUserError('flow.error.netflixProfileMissing', {}, 'The Netflix profile chosen at sign-in is no longer on the account');
    }
    if (!state.startsWith('away:')) return readSearchResults(obj(parseJson(state))?.cards);
    if (reopened) throw new Error(`Netflix did not open its search page (${state})`);
    reopened = true;
    await page.evaluate(leavePageFor(url)).catch(() => {});
  }
}

/**
 * The titles Netflix's search lists for the account, in its order: read from its search page in
 * Yobi's browser, as the signed-in profile. Nothing plays, so it goes on beside a title being watched.
 */
export async function searchNetflix(ref: VideoRef, signal?: AbortSignal, access?: Pick<ReadAccess, 'signIn'>): Promise<VideoSearchResult[]> {
  refuseSignedOutRun(access);
  const found = await inNetflixPage(ref.url, signal, 'flow.error.ytdlInfoUnreadable', 'search', (page, profileId) => readSearchPage(page, ref.url, profileId));
  sendLog(`🔎 [Netflix] The search listed ${found.length} titles`);
  return found.slice(0, SEARCH_RESULTS_MAX).map(({ id, title }) => ({ url: netflixWatchUrl(id), title }));
}

/**
 * One page of Netflix opened in Yobi's browser as the signed-in profile and handed to `work`.
 * Signed out, no browser starts. A failure is worded for the person (`unreadable` when it is
 * nothing they can act on); a Stop goes up as it is.
 */
async function inNetflixPage<T>(
  url: string,
  signal: AbortSignal | undefined,
  unreadable: string,
  what: string,
  work: (page: SitePage, profileId: string) => Promise<T>,
): Promise<T> {
  if (!netflixAccountStatus().loggedIn) throw needsSignIn();
  const browser = await netflixBrowser();
  // Asked again: the person may have signed out while the browsers were looked for.
  const profile = appConfig.netflixBrowser.profile;
  if (!netflixAccountStatus().loggedIn || !profile) throw needsSignIn();
  try {
    return await withBrowserPage(
      {
        exe: browser.exe,
        profileDir: netflixProfileDir(),
        url,
        initScript: NETFLIX_MANIFEST_HOOK,
        blockedUrls: NETFLIX_BLOCKED_URLS,
        site: 'Netflix',
      },
      signal,
      (page) => work(page, profile.id),
    );
  } catch (err) {
    if (signal?.aborted || err instanceof FlowUserError) throw err;
    if (err instanceof BrowserLaunchError) {
      throw new FlowUserError('flow.error.netflixBrowserStart', { browser: browser.label }, err.message);
    }
    if (err instanceof SitePageTimeout) {
      // A profile with a PIN asks for it on the profile screen, which Yobi never answers.
      if (profile.locked) throw new FlowUserError('flow.error.netflixProfileLocked', { name: profile.name }, `The Netflix profile ${profile.name} asks for its PIN`);
      throw new FlowUserError('flow.error.videoPageTimeout', { site: site() }, err.message);
    }
    throw new FlowUserError(unreadable, { site: site() }, `Could not read the Netflix ${what}: ${errorText(err)}`);
  }
}

/** The track a language tag names, or the error listing the languages the title has. */
function trackFor(tracks: readonly NetflixTextTrack[], language: string, playerTrackId: string): NetflixTextTrack | null {
  if (!language) return defaultTrack(tracks, appConfig.locale ?? '', playerTrackId);
  const track = trackByTag(tracks, language);
  if (track) return track;
  const available = tracks.map(trackTag).join(', ');
  throw new FlowUserError(
    'flow.error.subtitlesLanguageMissing',
    { language, available },
    `This Netflix title has no ${language} subtitles (it has: ${available})`,
  );
}

/** A title's subtitles in `language` ("" = the app's language, else the player's, else Netflix's first), with their timing. */
export async function readNetflixWords(ref: VideoRef, language: string, signal?: AbortSignal): Promise<NetflixRead> {
  const read = await readNetflix(ref, signal, (tracks, playerTrackId) => trackFor(tracks, language, playerTrackId));
  if (read.words) sendLog(`💬 [Netflix] ${ref.id}: ${trackTag(read.words.track)} subtitles — ${read.words.cues.length} cues`);
  return read;
}

async function netflixSubtitles(ref: VideoRef, language: string, signal?: AbortSignal): Promise<TimedSubtitles> {
  const { words } = await readNetflixWords(ref, language, signal);
  if (!words) throw new FlowUserError('flow.error.videoNoSubtitles', {}, 'This Netflix title has no subtitles');
  return { language: trackTag(words.track), auto: false, cues: words.cues };
}

function refuseSignedOutRun(access: Pick<ReadAccess, 'signIn'> | undefined): void {
  // A run that may not use the owner's sign-ins cannot read Netflix at all.
  if (access?.signIn === 'none') throw needsSignIn();
}

/** The series with each episode's own link. */
function linkedSeries(series: NetflixSeries): VideoSeries {
  return {
    name: series.name,
    at: series.at,
    seasons: series.seasons.map((season) => ({
      title: season.title,
      episodes: season.episodes.map(({ id, ...episode }) => ({ ...episode, url: netflixWatchUrl(id) })),
    })),
  };
}

async function netflixInfo(ref: VideoRef, signal?: AbortSignal, access?: Pick<ReadAccess, 'signIn'>): Promise<VideoInfo> {
  refuseSignedOutRun(access);
  const { title, tracks, series } = await readNetflix(ref, signal, null);
  const has = tracks.length > 0;
  return {
    ref,
    title: title.title,
    channel: '',
    durationS: title.durationS,
    cover: title.cover,
    summary: has,
    ...(has
      ? {
        subtitles: (stop?: AbortSignal, language = '') => netflixSubtitles(ref, language, stop),
        subtitleLanguages: tracks.map((track) => ({ language: trackTag(track), name: trackLabel(track) })),
      }
      : {}),
    ...(series ? { series: linkedSeries(series) } : {}),
    choices: () => [],
  };
}

async function netflixTranscript(ref: VideoRef, signal?: AbortSignal, access?: Pick<ReadAccess, 'signIn'>): Promise<string | null> {
  refuseSignedOutRun(access);
  const { words } = await readNetflixWords(ref, '', signal);
  const text = words ? cuesText(words.cues) : '';
  return text || null;
}

export const netflixVideo: SelfDownloadVideoSite = {
  info: netflixInfo,
  transcript: netflixTranscript,
  search: searchNetflix,
  // Never reached through the menu, which offers no file of the video: a flow's own download step asking for one.
  download: () => Promise.reject(new FlowUserError('flow.error.videoWordsOnly', { site: site() }, 'Netflix gives a title\'s subtitles only: its video is protected and is not downloaded')),
  open: (ref) => openNetflixTitle(ref.url),
  chatCover: (info) => coverForChat({ prefix: 'nflx', id: info.ref.id, url: info.cover, host: /(^|\.)(?:nflxso\.net|nflximg\.net|nflximg\.com|nflxext\.com)$/i }),
};
