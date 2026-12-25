import { BrowserWindow, session } from 'electron';
import { sendLog } from './helpers';
import { fetchRawResponse } from './pageLoader';
import { YOUTUBE_PARTITION, youtubeLane } from './flow/lanes';
import { num, obj, str } from './flow/skills/jsonPick';
import type { Json } from './flow/skills/jsonPick';
import { SILENT_WEB_PREFERENCES, muteWindow, hideBeforeMapping, parkWindowOffscreen } from './silentWindow';
import { userAgentForUrl } from './userAgent';
import { carryYoutubeClearance, youtubeClearanceCookie } from './youtubeClearance';
import { askYoutubePlayer, stayOnYoutubeWww } from './youtubePlayer';
import { BOT_CHECK_PAUSE_MS, BOT_CHECK_READS } from './youtubeVideoInfo';
import type { YoutubeCaptionTrack } from './youtubeVideoInfo';
import { youtubeWatchUrl } from '../shared/youtubeUrl';
import { raceAbort } from './promiseRace';

export const CAPTIONS_READ_MS = 60_000;
const POLL_MS = 400;
const SCRIPT_MS = 5_000;
const ASK_AGAIN_MS = 3_000;
export const STALL_MS = 6_000;

function baseLanguage(code: string): string {
  return code.toLowerCase().split('-')[0];
}

export function pickCaptionTrack(tracks: readonly YoutubeCaptionTrack[], defaultIndex: number, spokenLanguage = ''): YoutubeCaptionTrack | null {
  const usable = tracks.filter((track) => track.languageCode);
  const preferred = tracks[defaultIndex]?.languageCode ? tracks[defaultIndex] : undefined;
  const spoken = spokenLanguage !== '' && usable.some((track) => baseLanguage(track.languageCode) === baseLanguage(spokenLanguage));
  const own = spoken ? spokenLanguage : preferred?.languageCode ?? usable.find((track) => track.asr)?.languageCode ?? '';
  const sameLanguage = (track: YoutubeCaptionTrack): boolean => own !== '' && baseLanguage(track.languageCode) === baseLanguage(own);
  return usable.find((track) => !track.asr && track.languageCode === own)
    ?? usable.find((track) => !track.asr && sameLanguage(track))
    ?? usable.find((track) => track.asr && sameLanguage(track))
    ?? usable.find((track) => track.asr)
    ?? preferred
    ?? usable[0]
    ?? null;
}

export function captionsScript(track: YoutubeCaptionTrack, videoId: string): string {
  return `(() => {
  const want = { lang: ${JSON.stringify(track.languageCode)}, asr: ${track.asr}, video: ${JSON.stringify(videoId)} };
  const s = window.__yobiCaptions
    || (window.__yobiCaptions = { body: '', askedAt: 0, asked: 0, seen: 0, empty: 0, refused: 0, inFlight: 0, others: 0 });
  const wanted = (raw) => {
    try {
      const url = new URL(raw, location.href);
      if (!/\\/api\\/timedtext$/.test(url.pathname)) return null;
      if (url.searchParams.get('v') !== want.video) {
        s.others++;
        return null;
      }
      if (url.searchParams.get('lang') !== want.lang || url.searchParams.has('tlang')) return null;
      if ((url.searchParams.get('kind') === 'asr') !== want.asr) return null;
      return url;
    } catch (e) {
      return null;
    }
  };
  if (!s.hooked) {
    s.hooked = true;
    const pageFetch = window.fetch;
    const take = (text) => {
      if (s.body || !text) return;
      if (text.trim().charAt(0) === '{') s.body = text;
      else s.refused++;
    };
    const keep = (url, body) => {
      if (!body) s.empty++;
      if (s.body || !body) return;
      if (url.searchParams.get('fmt') === 'json3') {
        take(body);
        return;
      }
      url.searchParams.set('fmt', 'json3');
      pageFetch.call(window, url.href, { credentials: 'include' })
        .then((response) => response.text())
        .then(take)
        .catch(() => {});
    };
    const started = () => {
      s.seen++;
      s.inFlight++;
    };
    const ended = () => {
      s.inFlight = Math.max(0, s.inFlight - 1);
    };
    window.fetch = function (input) {
      const result = pageFetch.apply(this, arguments);
      const url = wanted(typeof input === 'string' ? input : String((input && input.url) || ''));
      if (url) {
        started();
        result.then((response) => response.clone().text()).then((text) => keep(url, text)).catch(() => {}).then(ended);
      }
      return result;
    };
    const open = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, raw) {
      this.__yobiCaptions = wanted(String(raw));
      return open.apply(this, arguments);
    };
    const send = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function () {
      const url = this.__yobiCaptions;
      if (url) {
        started();
        this.addEventListener('load', () => { try { keep(url, this.responseText); } catch (e) {} });
        this.addEventListener('loadend', ended);
      }
      return send.apply(this, arguments);
    };
  }
  if (s.body) return { body: s.body };
  const player = document.getElementById('movie_player');
  const ready = Boolean(player && typeof player.setOption === 'function');
  const response = (player && typeof player.getPlayerResponse === 'function' && player.getPlayerResponse()) || {};
  const status = response.playabilityStatus || {};
  const bot = status.status === 'LOGIN_REQUIRED' && !response.videoDetails
    && Boolean(status.errorScreen && status.errorScreen.playerInterstitialRenderer);
  const state = { page: performance.timeOrigin, bot, player: ready, asked: s.asked, seen: s.seen, empty: s.empty, refused: s.refused, others: s.others, ad: Boolean(player && player.classList && player.classList.contains('ad-showing')) };
  const video = document.querySelector('#movie_player video');
  if (state.ad && video && video.paused && typeof player.playVideo === 'function') {
    try {
      player.mute();
      player.playVideo();
    } catch (e) {}
  }
  if (!ready || bot || s.inFlight > 0 || Date.now() - s.askedAt < ${ASK_AGAIN_MS}) return state;
  s.askedAt = Date.now();
  s.asked++;
  try {
    player.loadModule('captions');
    player.setOption('captions', 'track', {});
    player.setOption('captions', 'track', { languageCode: want.lang, kind: want.asr ? 'asr' : '' });
  } catch (e) {}
  return state;
})()`;
}

export function stallWatch(since: number | null, state: Json | null | undefined, now: number): { since: number | null; reopen: boolean } {
  if (state?.player !== true || state.ad === true || num(state.seen) > 0) return { since: null, reopen: false };
  if (since === null) return { since: now, reopen: false };
  return now - since >= STALL_MS ? { since: null, reopen: true } : { since, reopen: false };
}

const REFUSALS_MAX = 3;

export function captionsRefused(state: Json | null | undefined): boolean {
  return num(state?.refused) >= REFUSALS_MAX;
}

function describeState(state: Json): string {
  if (state.player !== true) return 'no player on the page';
  const ad = state.ad === true ? ', an ad was showing' : '';
  return `asked the player ${num(state.asked)} times, ${num(state.seen)} requests for the track, ${num(state.empty)} empty, ${num(state.refused)} refused, ${num(state.others)} for another video${ad}`;
}

function stopped(signal: AbortSignal): unknown {
  return signal.reason ?? new Error('YouTube captions read stopped');
}

export function captionsLinkOf(answer: string, track: YoutubeCaptionTrack): string {
  const data = obj(JSON.parse(answer));
  const status = str(obj(data?.playabilityStatus)?.status);
  if (status !== 'OK') throw new Error(`the player answered ${status || 'no status'}`);
  const listed = obj(obj(data?.captions)?.playerCaptionsTracklistRenderer)?.captionTracks;
  const found = (Array.isArray(listed) ? listed : []).map(obj)
    .find((item) => item?.languageCode === track.languageCode && (item.kind === 'asr') === track.asr);
  if (!found) throw new Error(`the player lists no ${track.languageCode} track`);
  const url = new URL(str(found.baseUrl), 'https://www.youtube.com');
  if (url.origin !== 'https://www.youtube.com' || url.pathname !== '/api/timedtext') throw new Error('the track links to another page');
  url.searchParams.set('fmt', 'json3');
  return url.href;
}

export async function readCaptionsDirectly(videoId: string, track: YoutubeCaptionTrack, signal: AbortSignal | undefined): Promise<unknown> {
  const url = captionsLinkOf(await askYoutubePlayer(videoId, signal), track);
  const pass = await youtubeClearanceCookie();
  const { status, text } = await fetchRawResponse(url, {
    headers: { 'User-Agent': userAgentForUrl(url), ...(pass ? { Cookie: pass } : {}) },
    validateRedirectHost: stayOnYoutubeWww,
    ...(signal ? { signal } : {}),
  });
  if (status >= 400) throw new Error(`the captions answered HTTP ${status}`);
  if (!text.trimStart().startsWith('{')) throw new Error(text ? 'the captions answered a page' : 'the captions answered nothing');
  return JSON.parse(text) as unknown;
}

export async function readYoutubeCaptions(videoId: string, track: YoutubeCaptionTrack, signal?: AbortSignal): Promise<unknown> {
  signal?.throwIfAborted();
  try {
    return await raceAbort(readCaptionsDirectly(videoId, track, signal), signal, stopped);
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`[YouTube] No captions without the page (${err instanceof Error ? err.message : String(err)}); opening it`);
  }
  const run = youtubeLane.runExclusive(async () => {
    signal?.throwIfAborted();
    return readInWindow(videoId, track, signal);
  });
  return raceAbort(run, signal, stopped);
}

async function readInWindow(videoId: string, track: YoutubeCaptionTrack, signal: AbortSignal | undefined): Promise<unknown> {
  const url = youtubeWatchUrl(videoId);
  const win = new BrowserWindow({
    width: 1_280,
    height: 900,
    show: false,
    skipTaskbar: true,
    focusable: false,
    hasShadow: false,
    hiddenInMissionControl: process.platform === 'darwin',
    webPreferences: {
      session: session.fromPartition(YOUTUBE_PARTITION),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      disableDialogs: true,
      ...SILENT_WEB_PREFERENCES,
    },
  });
  muteWindow(win);
  win.webContents.setUserAgent(userAgentForUrl(url));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  let loadError = '';
  win.webContents.on('did-fail-load', (_event, code, description, _url, isMainFrame) => {
    if (isMainFrame && code !== -3) loadError = `${description} (${code})`;
  });
  const script = captionsScript(track, videoId);
  const started = Date.now();
  let last = 'the page never answered';
  let stalledSince: number | null = null;
  const botChecked = new Set<number>();
  const open = async (): Promise<void> => {
    await win.webContents.session.clearStorageData().catch(() => {});
    await carryYoutubeClearance(win.webContents.session);
    void win.loadURL(url).catch(() => {});
  };
  try {
    hideBeforeMapping(win);
    win.showInactive();
    parkWindowOffscreen(win);
    await open();
    while (Date.now() - started < CAPTIONS_READ_MS) {
      signal?.throwIfAborted();
      if (loadError) throw new Error(`The YouTube page did not load: ${loadError}`);
      const answer = obj(await Promise.race([
        win.webContents.executeJavaScript(script, true).catch(() => null) as Promise<unknown>,
        new Promise((resolve) => setTimeout(resolve, SCRIPT_MS, null)),
      ]));
      const body = str(answer?.body);
      if (body) return JSON.parse(body) as unknown;
      if (answer) last = describeState(answer);
      if (captionsRefused(answer)) throw new Error(`YouTube refused the ${track.languageCode} captions (${last})`);
      if (answer?.bot === true && !botChecked.has(num(answer.page))) {
        botChecked.add(num(answer.page));
        if (botChecked.size >= BOT_CHECK_READS) {
          throw new Error(`YouTube refused the ${track.languageCode} captions (its bot check, ${botChecked.size} times)`);
        }
        await new Promise((resolve) => setTimeout(resolve, BOT_CHECK_PAUSE_MS));
        stalledSince = null;
        await open();
        continue;
      }
      const stall = stallWatch(stalledSince, answer, Date.now());
      stalledSince = stall.since;
      if (stall.reopen) await open();
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
    signal?.throwIfAborted();
    throw new Error(`YouTube gave no ${track.languageCode} captions within ${CAPTIONS_READ_MS / 1_000} s (${last})`);
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
}
