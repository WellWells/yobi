const DISCUSSION_HOSTS: readonly string[] = [
  'ptt.cc', 'reddit.com', 'dcard.tw', 'mobile01.com', 'forum.gamer.com.tw', '5ch.net', 'news.ycombinator.com',
];
const DISCUSSION_MARKUP =
  /(?:"@type"\s*:\s*(?:\[[^\]]*?)?"|itemtype\s*=\s*["']https?:\/\/schema\.org\/)(?:DiscussionForumPosting|QAPage|SocialMediaPosting)\b/;

export const MIN_ARTICLE_CHARS = 400;

export function isDiscussionPage(html: string, url: string): boolean {
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
  }
  if (DISCUSSION_HOSTS.some((site) => host === site || host.endsWith(`.${site}`))) return true;
  return DISCUSSION_MARKUP.test(html);
}
