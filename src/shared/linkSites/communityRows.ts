import { parseBlueskyUrl } from './blueskyLinks';
import { parseDoubanUrl } from './doubanLinks';
import { parseFourChanUrl } from './fourChanLinks';
import { parseLinkedInUrl } from './linkedInLinks';
import { parseMastodonUrl } from './mastodonLinks';
import { parseNineGagUrl } from './nineGagLinks';
import { parseOdyseeUrl } from './odyseeLinks';
import { parseOkRuUrl } from './okRuLinks';
import { parsePinterestUrl } from './pinterestLinks';
import { parsePx500Url } from './px500Links';
import { parseSnapchatUrl } from './snapchatLinks';
import { parseTumblrUrl } from './tumblrLinks';
import { parseZhihuUrl } from './zhihuLinks';
import type { PostRow, PostSiteId } from './types';

interface ParsedLink {
  id: string;
  author: string;
  url: string;
  kind?: string;
}

interface RowSpec extends Pick<PostRow, 'analysisReplies'> {
  id: PostSiteId;
  label: string;
  parse(token: string): ParsedLink | null;
}

/**
 * What a link begins with, its scheme left out or not. Every word of a pasted text is matched
 * against every row, and parsing a long one without spaces as a host name takes a long time.
 */
const LINK_START = /^(?:https?:\/\/)?[a-z0-9.-]{1,255}\//i;

/**
 * A post row whose link parser alone decides which links are its own. All of them also read as
 * plain pages.
 */
function postRow({ id, label, parse, ...abilities }: RowSpec): PostRow {
  return {
    id,
    label,
    shape: 'post',
    readsAsPage: true,
    ...abilities,
    match(token) {
      const link = LINK_START.test(token.trimStart()) ? parse(token) : null;
      if (!link) return null;
      const { url, id: postId, author, kind } = link;
      return { site: id, shape: 'post', url, id: postId, author, ...(kind ? { kind } : {}) };
    },
  };
}

/*
 * Social, forum and picture sites read through their own public pages or APIs: text, pictures or
 * video forwarded, the comments a visitor is shown analyzed. Each reader's file says what its site
 * shows.
 */
export const COMMUNITY_ROWS: readonly PostRow[] = [
  postRow({ id: 'bluesky', label: 'Bluesky', parse: parseBlueskyUrl, analysisReplies: 100 }),
  // A fixed table of servers: an unknown one is never asked.
  postRow({ id: 'mastodon', label: 'Mastodon', parse: parseMastodonUrl, analysisReplies: 60 }),
  postRow({ id: 'linkedin', label: 'LinkedIn', parse: parseLinkedInUrl }),
  postRow({ id: 'pinterest', label: 'Pinterest', parse: parsePinterestUrl }),
  postRow({ id: 'tumblr', label: 'Tumblr', parse: parseTumblrUrl }),
  postRow({ id: 'zhihu', label: 'Zhihu', parse: parseZhihuUrl, analysisReplies: 60 }),
  postRow({ id: 'douban', label: 'Douban', parse: parseDoubanUrl, analysisReplies: 100 }),
  postRow({ id: 'ninegag', label: '9GAG', parse: parseNineGagUrl, analysisReplies: 60 }),
  postRow({ id: 'px500', label: '500px', parse: parsePx500Url }),
  postRow({ id: 'snapchat', label: 'Snapchat', parse: parseSnapchatUrl, analysisReplies: 105 }),
  postRow({ id: 'odysee', label: 'Odysee', parse: parseOdyseeUrl }),
  postRow({ id: 'okru', label: 'OK.ru', parse: parseOkRuUrl }),
  // Worksafe boards only (`fourChanLinks.ts`).
  postRow({ id: 'fourchan', label: '4chan', parse: parseFourChanUrl, analysisReplies: 100 }),
];
