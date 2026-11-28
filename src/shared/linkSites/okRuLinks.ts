/*
 * OK.ru (Odnoklassniki) post links: a group's topic (`/group/<id>/topic/<id>`, or the group's short
 * name in place of `group/<id>`), a person's note (`/profile/<id>/statuses/<id>`, or their short
 * name) and a video (`/video/<id>`, `/videoembed/<id>`), on ok.ru or its phone site m.ok.ru.
 *
 * Groups, profiles, albums, live streams, the video showcase and every other page are not this
 * row's: such a link reaches the agent like any other. Query parameters are dropped and the link is
 * rebuilt from its parts. A topic, a note and a video number their ids apart, so the id says which.
 */

const HOSTS = new Set(['ok.ru', 'www.ok.ru', 'm.ok.ru']);

const ID = '\\d{6,20}';
/** A group's or a person's short name ("gruppa", "admin"). */
const SHORT_NAME = '[A-Za-z0-9][A-Za-z0-9._-]{1,49}';

const TOPIC = new RegExp(`^/(group/\\d{3,20}|${SHORT_NAME})/topic/(${ID})/?$`);
const NOTE = new RegExp(`^/(profile/\\d{3,20}|${SHORT_NAME})/statuses/(${ID})/?$`);
const VIDEO = new RegExp(`^/(?:video|videoembed)/(${ID})/?$`);

/** Section names no group or person is called by. */
const RESERVED = new Set(['group', 'profile', 'video', 'videoembed', 'live', 'dk']);

export interface OkRuLink {
  /** `topic-<id>`, `status-<id>` or `video-<id>`. */
  id: string;
  /** Always "": a link names a group at most, and the reader says who wrote the post. */
  author: string;
  url: string;
}

/** Whether a host is OK.ru's own site. */
export function isOkRuHost(host: string): boolean {
  return HOSTS.has(host.toLowerCase());
}

export function okRuVideoUrl(videoId: string): string {
  return `https://ok.ru/video/${videoId}`;
}

/**
 * An OK.ru post link; null for anything else. http(s) with no user, password or port; the scheme
 * may be left out, as every post row takes it.
 */
export function parseOkRuUrl(raw: string): OkRuLink | null {
  const trimmed = raw.trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port) return null;
  if (!isOkRuHost(url.hostname)) return null;

  const video = VIDEO.exec(url.pathname);
  if (video) return { id: `video-${video[1]}`, author: '', url: okRuVideoUrl(video[1]) };
  const note = NOTE.exec(url.pathname);
  if (note && !RESERVED.has(note[1].toLowerCase())) return { id: `status-${note[2]}`, author: '', url: `https://ok.ru/${note[1]}/statuses/${note[2]}` };
  const topic = TOPIC.exec(url.pathname);
  if (topic && !RESERVED.has(topic[1].toLowerCase())) {
    return { id: `topic-${topic[2]}`, author: '', url: `https://ok.ru/${topic[1]}/topic/${topic[2]}` };
  }
  return null;
}
