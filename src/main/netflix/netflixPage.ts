/*
 * What a read of Netflix's player page sets up in the user's browser before the page's own
 * scripts run. With the video's byte ranges refused, the manifest
 * and the subtitle files still arrive, and nothing of the picture or the sound is fetched.
 */

/** Netflix's video and sound: byte ranges of a stream on its file servers (`Network.setBlockedURLs` patterns). */
export const NETFLIX_BLOCKED_URLS = ['*.nflxvideo.net/range/*'] as const;

/**
 * Keeps every manifest Netflix's player parses (the answers whose `result` lists `textTracks`) on
 * the page, for the read to pick the subtitle tracks from: the player's requests are encrypted on
 * the wire, and this is where it reads them itself. Nothing the page sends is changed.
 */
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

/**
 * The subtitle track the player shows, read and never set: `{ id, tag }`, `'off'`, or null while
 * the player is not up yet.
 */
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

/**
 * Sends the page to `url`, marking the page being left: a probe asked before the next page has
 * committed is still answered by this one (on /browse, for the profile it showed before a reload).
 */
export function leavePageFor(url: string): string {
  return `(() => { window.__yobiLeft = true; location.replace(${JSON.stringify(url)}); })()`;
}

/** The first statement of a probe: no answer from a page that is being left. */
export const SKIP_LEFT_PAGE = 'if (window.__yobiLeft) return null;';

/** Netflix's "Who's watching?" screen, where a person picks the profile to watch as. */
export const NETFLIX_PROFILES_URL = 'https://www.netflix.com/ProfilesGate';

/**
 * The profile the page runs as, from the page's own data, as `{ id, name, locked }`; null when the
 * page does not say. `userGuid` is the profile watching, the id its tile on the profile screen
 * carries; `guid` is the account owner's whoever watches, so it is never read.
 */
export const PAGE_PROFILE = `(function () {
  try {
    var u = netflix.reactContext.models.userInfo.data;
    if (u && u.userGuid) return { id: u.userGuid, name: u.name || '', locked: u.isProfileLocked === true };
  } catch (e) {}
  return null;
})()`;
