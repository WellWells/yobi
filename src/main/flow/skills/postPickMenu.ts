import { t } from '../../i18n';
import type { FlowButton } from '../../../shared/types';
import { photoUrl } from '../../../shared/xMedia';
import { formatDuration } from '../../../shared/ytdl';
import type { PostPick, PostPicks } from './xPosts';

const MAX_PICK_ITEMS = 10;

export function pickWindow(items: readonly PostPick[], size = MAX_PICK_ITEMS): PostPick[] {
  if (items.length <= size) return [...items];
  const linked = items.findIndex((item) => item.linked);
  const at = linked >= 0 ? linked : items.length - 1;
  const start = Math.min(Math.max(0, at - Math.floor(size / 2)), items.length - size);
  return items.slice(start, start + size);
}

function pickLabel(item: PostPick, strings: Record<string, string>): string {
  const number = String(item.number);
  const duration = formatDuration(item.media.durationMs / 1_000);
  const label = item.media.kind === 'photo'
    ? t(strings, 'xMedia.story.photo', { number })
    : duration ? t(strings, 'xMedia.story.video', { number, duration }) : t(strings, 'xMedia.story.videoUntimed', { number });
  return item.linked ? t(strings, 'xMedia.story.linked', { label }) : label;
}

export function pickThumb(item: PostPick): string {
  return photoUrl(item.media, 'small');
}

export function pickMenuButtons(picks: PostPicks, allCount: number, strings: Record<string, string>, analyze = true): FlowButton[] {
  const items = pickWindow(picks.items).map((item) => ({ label: pickLabel(item, strings), input: item.link }));
  const { account } = picks;
  if (!account) return [...items, { label: t(strings, 'xMedia.story.all', { count: String(allCount) }), input: picks.all }];
  return [
    ...(analyze ? [{ label: t(strings, 'x.analyze.account'), input: account.analyze }] : []),
    ...items,
    ...(account.stories ? [{ label: t(strings, 'xMedia.profile.stories', { count: String(account.stories.count) }), input: account.stories.link }] : []),
    { label: t(strings, 'xMedia.profile.all', { count: String(account.allCount) }), input: picks.all },
  ];
}

export function pickCover(picks: PostPicks): string {
  if (picks.account?.cover) return picks.account.cover;
  return (picks.items.find((item) => item.linked) ?? picks.items.at(-1))?.media.image ?? '';
}
