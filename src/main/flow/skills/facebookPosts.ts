import { facebookHandleOf, facebookPhotoLink, parseFacebookUrl, type FacebookRef } from '../../../shared/facebookLinks';
import { photoMedia, videoMedia, type FacebookPage } from './facebookMedia';
import { arr, num, obj, str, type Json } from './jsonPick';
import type { XMedia, XPost, XThread } from './xPosts';

export { photoMedia, readFacebookPage, readPhotoPage, videoMedia, type FacebookPage } from './facebookMedia';

function textOf(value: unknown): string {
  return str(obj(value)?.text);
}

function postFeedbackId(value: unknown): string {
  const id = str(obj(value)?.id);
  try {
    return /^feedback:(?:\d+|pfbid0[A-Za-z0-9]+)$/.test(atob(id)) ? id : '';
  } catch {
    return '';
  }
}

function commentTotal(page: FacebookPage, feedbackId: string): number {
  let total = 0;
  for (const o of feedbackId ? page.byId.get(feedbackId) ?? [] : []) {
    const counts = [
      num(o.total_comment_count),
      num(obj(obj(o.comment_rendering_instance)?.comments)?.total_count),
      num(obj(obj(o.comment_rendering_instance_for_feed_location)?.comments)?.total_count),
    ];
    total = Math.max(total, ...counts);
  }
  return total;
}

function eachObject(node: unknown, visit: (json: Json) => void, skip: ReadonlySet<string> = new Set(), depth = 0): void {
  if (!node || typeof node !== 'object' || depth > 12) return;
  if (Array.isArray(node)) {
    for (const item of node) eachObject(item, visit, skip, depth + 1);
    return;
  }
  const json = node as Json;
  visit(json);
  for (const [key, value] of Object.entries(json)) if (!skip.has(key)) eachObject(value, visit, skip, depth + 1);
}

function attachedMedia(attachments: unknown): Array<{ kind: 'Photo' | 'Video'; id: string }> {
  const out: Array<{ kind: 'Photo' | 'Video'; id: string }> = [];
  eachObject(attachments, (json) => {
    const kind = json.__typename;
    const id = str(json.id);
    if ((kind === 'Photo' || kind === 'Video') && id && !out.some((m) => m.id === id)) out.push({ kind, id });
  }, new Set(['creation_story']));
  return out;
}

interface PostFields {
  text: string;
  name: string;
  author: string;
  createdAt: number;
  feedbackId: string;
  postId: string;
  link: string;
}

function actorOf(o: Json): Json | undefined {
  const story = obj(o.creation_story);
  return obj(arr(o.actors)[0]) ?? obj(o.owner) ?? obj(arr(story?.actors)[0]) ?? obj(o.video_owner)
    ?? obj(obj(story?.short_form_video_context)?.video_owner) ?? obj(obj(o.short_form_video_context)?.video_owner)
    ?? obj(obj(o.feedback)?.owning_profile);
}

function personOf(page: FacebookPage, actor: Json | undefined): { name: string; url: string } {
  const all = [actor, ...(page.byId.get(str(actor?.id)) ?? [])].filter((o): o is Json => o !== undefined);
  return { name: all.map((o) => str(o.name)).find(Boolean) ?? '', url: all.map((o) => str(o.url)).find(Boolean) ?? '' };
}

function messageOf(o: Json): string {
  const story = obj(o.creation_story);
  const content = obj(obj(obj(o.comet_sections)?.content)?.story);
  return textOf(o.message) || textOf(content?.message) || textOf(story?.message)
    || textOf(obj(obj(obj(story?.comet_sections)?.message)?.story)?.message);
}

function readFields(page: FacebookPage, objects: readonly Json[]): PostFields {
  const fields: PostFields = { text: '', name: '', author: '', createdAt: 0, feedbackId: '', postId: '', link: '' };
  for (const o of objects) {
    const story = obj(o.creation_story);
    const actor = personOf(page, actorOf(o));
    fields.text ||= messageOf(o);
    fields.name ||= actor.name;
    fields.author ||= facebookHandleOf(actor.url);
    fields.createdAt ||= (num(o.creation_time) || num(story?.creation_time) || num(o.publish_time) || num(o.created_time)) * 1_000;
    fields.feedbackId ||= postFeedbackId(o.feedback) || postFeedbackId(story?.feedback);
    fields.postId ||= str(o.post_id) || str(story?.post_id);
    fields.link ||= parseFacebookUrl(str(o.permalink_url) || str(story?.url))?.url ?? '';
  }
  return fields;
}

function refersTo(o: Json, videoId: string): boolean {
  if (o.id === videoId || obj(o.video)?.id === videoId) return true;
  return attachedMedia(o.attachments).some((m) => m.id === videoId);
}

export interface FacebookRead {
  thread: XThread;
  feedbackId: string;
}

function postOf(page: FacebookPage, fields: PostFields, ref: FacebookRef, media: XMedia[], quoteMedia: XMedia[]): XPost {
  return {
    id: fields.postId || ref.id,
    author: fields.author,
    name: fields.name,
    createdAt: fields.createdAt,
    text: fields.text,
    link: fields.link || ref.url,
    image: media[0]?.image ?? '',
    replyCount: commentTotal(page, fields.feedbackId),
    likeCount: 0,
    inReplyTo: '',
    isRepost: false,
    media,
    quoteMedia,
  };
}

export function readVideoPage(page: FacebookPage, ref: FacebookRef): FacebookRead | null {
  const video = videoMedia(page, ref.id);
  const posts = page.posts.filter((o) => refersTo(o, ref.id));
  const fields = readFields(page, posts);
  if (!video && !fields.text && !fields.feedbackId) return null;
  const focal = postOf(page, { ...fields, link: '' }, ref, video ? [video] : [], []);
  return { thread: { focal, replies: [] }, feedbackId: fields.feedbackId };
}

export function photoPostId(page: FacebookPage, photoId: string): string {
  for (const o of page.byId.get(photoId) ?? []) {
    const container = obj(o.container_story);
    if (!container) continue;
    const id = str(container.post_id) || (page.byId.get(str(container.id)) ?? []).map((c) => str(c.post_id)).find(Boolean);
    if (id) return id;
  }
  return '';
}

export function readPhotoLinkPage(page: FacebookPage, ref: FacebookRef): FacebookRead | null {
  const photo = photoMedia(page, ref.id);
  if (!photo) return null;
  const objects = page.byId.get(ref.id) ?? [];
  const containers = objects.map((o) => obj(o.container_story)).filter((o): o is Json => o !== undefined);
  const fields = readFields(page, [...objects, ...containers]);
  const owner = fields.author || str(objects.map(actorOf).find(Boolean)?.id);
  const link = owner ? facebookPhotoLink(ref.id, owner) : ref.url;
  return { thread: { focal: postOf(page, { ...fields, postId: '', link }, ref, [photo], []), replies: [] }, feedbackId: fields.feedbackId };
}

function focalStory(page: FacebookPage, ref: FacebookRef): Json | undefined {
  for (const { name, data } of page.queries) {
    const node = obj(data.node_v2);
    if (name.startsWith('adp_CometSinglePost') && node?.__typename === 'Story') return node;
  }
  if (!/^\d+$/.test(ref.id)) return undefined;
  return page.posts.find((o) => o.__typename === 'Story' && str(o.post_id) === ref.id && 'comet_sections' in o);
}

function mediaOf(page: FacebookPage, attachments: unknown, photos: ReadonlyMap<string, Json[]>): XMedia[] {
  return attachedMedia(attachments)
    .map((m) => (m.kind === 'Video' ? videoMedia(page, m.id) : photoMedia(page, m.id, photos.get(m.id))))
    .filter((m): m is XMedia => m !== null);
}

export function postPhotoIds(page: FacebookPage, ref: FacebookRef): string[] {
  const story = focalStory(page, ref);
  return story ? attachedMedia(story.attachments).filter((m) => m.kind === 'Photo').map((m) => m.id) : [];
}

function storyObjects(page: FacebookPage, story: Json): Json[] {
  const content = obj(obj(obj(story.comet_sections)?.content)?.story);
  return [story, ...(content ? [content] : []), ...(page.byId.get(str(story.id)) ?? [])];
}

function sharedStory(objects: readonly Json[]): Json | undefined {
  const shared = objects.map((o) => obj(o.attached_story)).filter((o): o is Json => o !== undefined);
  const attached = shared.find((o) => arr(o.attachments).length > 0) ?? shared[0];
  if (attached) return attached;
  let shorts: Json | undefined;
  for (const o of objects) eachObject(o.attachments, (json) => { shorts ??= obj(json.fb_shorts_story); });
  return shorts;
}

function linkPreviews(attachments: unknown): string[] {
  const out: string[] = [];
  eachObject(attachments, (json) => {
    const url = str(json.url);
    if (json.__typename !== 'ExternalWebLink' || !/^https?:\/\//i.test(url) || out.includes(url)) return;
    if (parseFacebookUrl(url)?.kind !== 'photo') out.push(url);
  });
  return out;
}

function sameMedia(a: XMedia, b: XMedia): boolean {
  return a.image === b.image && a.variants[0]?.url === b.variants[0]?.url;
}

function quoteBlock(fields: PostFields): string {
  if (!fields.text) return '';
  const who = fields.author ? `@${fields.author}` : fields.name;
  return `${who ? `${who}: ` : ''}${fields.text}`.split('\n').map((line) => `> ${line}`).join('\n');
}

function attachmentsOf(objects: readonly Json[]): unknown {
  return objects.find((o) => arr(o.attachments).length > 0)?.attachments;
}

export function readPostPage(page: FacebookPage, ref: FacebookRef, photos: ReadonlyMap<string, Json[]> = new Map()): FacebookRead | null {
  const story = focalStory(page, ref);
  if (!story) return null;
  const objects = storyObjects(page, story);
  const fields = readFields(page, objects);
  const attachments = attachmentsOf(objects);
  const media = mediaOf(page, attachments, photos);
  const shared = sharedStory(objects);
  const sharedObjects = shared ? storyObjects(page, shared) : [];
  const quote = quoteBlock(readFields(page, sharedObjects));
  const quoteMedia = mediaOf(page, attachmentsOf(sharedObjects), photos).filter((q) => !media.some((m) => sameMedia(m, q)));
  const links = linkPreviews(attachments).filter((url) => !fields.text.includes(url));
  const text = [[fields.text, ...links].filter(Boolean).join('\n'), quote].filter(Boolean).join('\n\n');
  return { thread: { focal: postOf(page, { ...fields, text }, ref, media, quoteMedia), replies: [] }, feedbackId: fields.feedbackId };
}
