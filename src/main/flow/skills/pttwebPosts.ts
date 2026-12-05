import { load, type CheerioAPI } from 'cheerio';
import { imagesIn } from './pttImages';
import { cleanArticleText, datePushes, readPostedFrom, type PttArticle } from './pttPosts';
import type { UnreadPushes } from './xPosts';

const SYSTEM_LINE = /^※ (?:發信站|文章網址|編輯):/m;
const TITLE_BOARD = /\s+-\s+看板\S+$/;
const TALLY_KEYS = { LikeAction: 'push', DislikeAction: 'boo', Action: 'arrow' } as const;

function text($: CheerioAPI, selector: string): string {
  return $(selector).first().text().trim();
}

function headerTally($: CheerioAPI): UnreadPushes['tally'] | null {
  const tally = { push: 0, boo: 0, arrow: 0 };
  let seen = false;
  $('.e7-head link[itemprop="interactionType"]').each((_, link) => {
    const kind = /\/(\w+)$/.exec($(link).attr('href') ?? '')?.[1] as keyof typeof TALLY_KEYS | undefined;
    const key = kind ? TALLY_KEYS[kind] : undefined;
    const count = Number($(link).nextAll('[itemprop="userInteractionCount"]').first().text().trim());
    if (!key || !Number.isSafeInteger(count)) return;
    tally[key] = count;
    seen = true;
  });
  return seen ? tally : null;
}

function unreadPushes(floors: readonly number[], shown: number, tally: UnreadPushes['tally'] | null): UnreadPushes | undefined {
  if (!tally) return undefined;
  const count = tally.push + tally.boo + tally.arrow - shown;
  if (count <= 0) return undefined;
  const jump = floors.findIndex((floor, index) => floor !== index + 1);
  return { after: jump < 0 ? shown : jump, count, tally };
}

export function readPttwebArticle(html: string): PttArticle | null {
  const $ = load(html);
  const blocks = $('[itemprop="articleBody"]');
  if (blocks.length === 0) return null;
  blocks.find('.e7-richcontent').remove();
  const all = blocks.toArray().map((block) => $(block).text()).join('');
  const system = SYSTEM_LINE.exec(all);
  const body = cleanArticleText(system ? all.slice(0, system.index) : all);
  const author = text($, '.e7-head [itemprop="author"] [itemprop="name"]');
  if (!author && !body) return null;
  const published = Date.parse($('.e7-head meta[itemprop="datePublished"]').attr('content') ?? '');
  const createdAt = Number.isFinite(published) ? published : 0;
  const comments = $('[itemprop="comment"]').toArray().map((comment) => {
    const at = $(comment);
    return {
      row: {
        tag: at.find('.e7-left').first().text().trim(),
        user: at.find('[itemprop="author"] [itemprop="name"]').first().text().trim(),
        text: at.find('[itemprop="text"]').first().text().trim(),
        stamp: at.find('.e7-ipdatetime2 > span').first().text().trim(),
      },
      floor: Number(/(\d+)/.exec(at.find('.e7-ipdatetime2 .e7-floor').first().text())?.[1] ?? 0),
    };
  });
  const pushes = datePushes(comments.map((c) => c.row), createdAt);
  const unread = unreadPushes(comments.map((c) => c.floor), pushes.length, headerTally($));
  return {
    author,
    nickname: '',
    board: text($, '.e7-board-name-standalone'),
    title: ($('meta[property="og:title"]').attr('content') ?? '').replace(TITLE_BOARD, '').trim(),
    createdAt,
    body,
    images: imagesIn(body),
    pushes,
    from: system ? readPostedFrom(all.slice(system.index)) : '',
    ...(unread ? { unread } : {}),
  };
}
