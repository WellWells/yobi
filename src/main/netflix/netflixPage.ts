export const NETFLIX_BLOCKED_URLS = ['*.nflxvideo.net/range/*'] as const;

export const NETFLIX_MANIFEST_HOOK = `(() => {
  if (window.__yobiNetflix) return;
  var state = { manifests: [] };
  Object.defineProperty(window, '__yobiNetflix', { value: state });
  var parse = JSON.parse;
  JSON.parse = function () {
    var value = parse.apply(this, arguments);
    try {
      var result = value && value.result;
      if (result && typeof result === 'object' && Array.isArray(result.textTracks)) state.manifests.push(result);
    } catch (e) {}
    return value;
  };
})()`;

export const PLAYER_TRACK_PROBE = `(() => {
  try {
    var api = netflix.appContext.state.playerApp.getAPI().videoPlayer;
    var sessions = api.getAllPlayerSessionIds();
    if (!sessions.length) return null;
    var track = api.getVideoPlayerBySessionId(sessions[0]).getTimedTextTrack();
    return JSON.stringify(track ? { id: String(track.trackId || ''), tag: String(track.bcp47 || '') } : 'off');
  } catch (e) {
    return null;
  }
})()`;

export function leavePageFor(url: string): string {
  return `(() => { window.__yobiLeft = true; location.replace(${JSON.stringify(url)}); })()`;
}

export const SKIP_LEFT_PAGE = 'if (window.__yobiLeft) return null;';

export const NETFLIX_PROFILES_URL = 'https://www.netflix.com/ProfilesGate';

export const PAGE_PROFILE = `(function () {
  try {
    var u = netflix.reactContext.models.userInfo.data;
    if (u && u.userGuid) return { id: u.userGuid, name: u.name || '', locked: u.isProfileLocked === true };
  } catch (e) {}
  return null;
})()`;
