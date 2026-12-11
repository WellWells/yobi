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
import { parsePixnetUrl } from './pixnetLinks';
import { parseVocusUrl } from './vocusLinks';
import { parseMattersUrl } from './mattersLinks';
import { parseUdnBlogUrl } from './udnBlogLinks';
import { parseWalkerLandUrl } from './walkerlandLinks';
import { parseGamerHomeUrl } from './gamerHomeLinks';
import { parseIthelpUrl } from './ithelpLinks';
import { parseHackmdUrl } from './hackmdLinks';
import { parseIfoodieUrl } from './ifoodieLinks';
import { parseGuUrl, parseUniqloUrl } from './uniqloLinks';
import { parseTumblrUrl } from './tumblrLinks';
import { parseZhihuUrl } from './zhihuLinks';
import type { PostRow, PostSiteId } from './types';

interface ParsedLink {
  id: string;
  author: string;
  url: string;
  kind?: string;
}

interface RowSpec extends Pick<PostRow, 'analysisReplies' | 'region'> {
  id: PostSiteId;
  label: string;
  parse(token: string): ParsedLink | null;
}

const LINK_START = /^(?:https?:\/\/)?[a-z0-9.-]{1,255}\//i;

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

export const COMMUNITY_ROWS: readonly PostRow[] = [
  postRow({ id: 'bluesky', label: 'Bluesky', parse: parseBlueskyUrl, analysisReplies: 100 }),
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
  postRow({ id: 'fourchan', label: '4chan', parse: parseFourChanUrl, analysisReplies: 100 }),
  postRow({ id: 'pixnet', label: 'PIXNET', parse: parsePixnetUrl, region: 'tw' }),
  postRow({ id: 'vocus', label: 'vocus', parse: parseVocusUrl, region: 'tw' }),
  postRow({ id: 'matters', label: 'Matters', parse: parseMattersUrl }),
  postRow({ id: 'udnblog', label: 'udn blog', parse: parseUdnBlogUrl, region: 'tw' }),
  postRow({ id: 'walkerland', label: 'WalkerLand', parse: parseWalkerLandUrl, region: 'tw' }),
  postRow({ id: 'gamerhome', label: '巴哈姆特小屋', parse: parseGamerHomeUrl, region: 'tw' }),
  postRow({ id: 'ithelp', label: 'iT 邦幫忙', parse: parseIthelpUrl, region: 'tw' }),
  postRow({ id: 'hackmd', label: 'HackMD', parse: parseHackmdUrl }),
  postRow({ id: 'ifoodie', label: 'iFoodie', parse: parseIfoodieUrl, region: 'tw' }),
  postRow({ id: 'uniqlo', label: 'UNIQLO', parse: parseUniqloUrl }),
  postRow({ id: 'gu', label: 'GU', parse: parseGuUrl }),
];
