import { isFacebookHost } from '../../../shared/facebookLinks';
import { arr, findJson, num, obj, str, type Json } from './jsonPick';

export interface FacebookProfile {
  kind: 'page' | 'person' | 'group';
  id: string;
  name: string;
  verified: boolean;
  category: string;
  followers: string;
  following: string;
  friends: string;
  members: string;
  websites: string[];
}

const MAX_DEPTH = 90;
const MAX_WEBSITES = 5;

function socialKind(uri: string): 'followers' | 'following' | 'friends' | '' {
  let last = '';
  try {
    last = new URL(uri).pathname.split('/').filter(Boolean).pop() ?? '';
  } catch {
    return '';
  }
  if (last === 'followers') return 'followers';
  if (last === 'following') return 'following';
  return last === 'friends' || last.startsWith('friends_') ? 'friends' : '';
}

function textOf(value: unknown): string {
  return str(obj(value)?.text).trim();
}

function websitesIn(answers: readonly unknown[]): string[] {
  const out = new Set<string>();
  const visit = (node: unknown, depth: number, inTiles: boolean): void => {
    if (!node || typeof node !== 'object' || depth > MAX_DEPTH || out.size >= MAX_WEBSITES) return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item, depth + 1, inTiles);
      return;
    }
    const json = node as Json;
    if (inTiles && json.__typename === 'ExternalUrl') {
      const url = str(json.external_url);
      try {
        const parsed = new URL(url);
        if (/^https?:$/.test(parsed.protocol) && !isFacebookHost(parsed.hostname)) out.add(url);
      } catch {
      }
      return;
    }
    for (const [key, value] of Object.entries(json)) visit(value, depth + 1, inTiles || key === 'profile_tile_items');
  };
  for (const answer of answers) visit(answer, 0, false);
  return [...out];
}

function categoryIn(answers: readonly unknown[]): string {
  const card = findJson(answers, (json) => obj(json.profile_intro_card) !== undefined, MAX_DEPTH);
  for (const edge of arr(obj(obj(card?.profile_intro_card)?.context_items)?.edges)) {
    const node = obj(obj(edge)?.node);
    if (node?.profile_field_type === 'category') return textOf(node.short_title) || textOf(node.title);
  }
  return '';
}

export function readFacebookProfile(answers: readonly unknown[]): FacebookProfile | null {
  const holder = findJson(answers, (json) => {
    const renderer = obj(json.profile_header_renderer);
    return Boolean(renderer && (obj(renderer.user) || obj(renderer.group)));
  }, MAX_DEPTH);
  const renderer = obj(holder?.profile_header_renderer);
  const record = obj(renderer?.user) ?? obj(renderer?.group);
  if (!renderer || !record || !str(record.id)) return null;
  const empty = { category: '', followers: '', following: '', friends: '', members: '', websites: [] as string[] };
  if (obj(renderer.group)) {
    return {
      kind: 'group', id: str(record.id), name: str(record.name), verified: false, ...empty,
      members: str(obj(record.group_member_profiles)?.formatted_count_text).trim(),
    };
  }
  const profile: FacebookProfile = {
    kind: obj(record.delegate_page) ? 'page' : 'person',
    id: str(record.id),
    name: str(record.name),
    verified: record.show_verified_badge_on_profile === true,
    ...empty,
    category: categoryIn(answers),
    websites: websitesIn(answers),
  };
  for (const line of arr(obj(record.profile_social_context)?.content)) {
    const item = obj(line);
    const kind = socialKind(str(item?.uri));
    const text = textOf(item?.text);
    if (kind && text && !profile[kind]) profile[kind] = text;
  }
  return profile;
}

export interface FacebookFriend {
  name: string;
  link: string;
}

export interface FacebookFriends {
  count: number;
  listed: number;
  friends: FacebookFriend[];
}

function friendPages(answers: readonly unknown[]): Json[] {
  const pages: Json[] = [];
  const visit = (node: unknown, depth: number): void => {
    if (!node || typeof node !== 'object' || depth > MAX_DEPTH) return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item, depth + 1);
      return;
    }
    const json = node as Json;
    const page = obj(json.all_friends);
    if (page && Array.isArray(page.edges)) {
      pages.push(json);
      return;
    }
    for (const value of Object.values(json)) visit(value, depth + 1);
  };
  for (const answer of answers) visit(answer, 0);
  return pages;
}

export function readFacebookFriends(answers: readonly unknown[]): FacebookFriends {
  const out = new Map<string, FacebookFriend>();
  let count = 0;
  let listed = 0;
  for (const page of friendPages(answers)) {
    const data = obj(page.all_friends_data);
    count = Math.max(count, num(data?.friend_count));
    listed = Math.max(listed, num(data?.count));
    for (const edge of arr(obj(page.all_friends)?.edges)) {
      const node = obj(obj(edge)?.node);
      const id = str(node?.id);
      const name = str(node?.name);
      if (!id || !name || out.has(id)) continue;
      out.set(id, { name, link: str(node?.url) || `https://www.facebook.com/profile.php?id=${id}` });
    }
  }
  return { count: count || listed, listed: listed || count, friends: [...out.values()] };
}

export function friendCount(answers: readonly unknown[]): number {
  return readFacebookFriends(answers).friends.length;
}

export const FRIENDS_URL = 'https://www.facebook.com/friends/list';
