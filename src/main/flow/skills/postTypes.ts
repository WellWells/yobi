import type { PhotoCopy } from '../../../shared/xMedia';
import type { PostCard } from '../../../shared/postCard';
import type { SegmentPlan } from '../../downloader/streamTypes';
import { type PostAudience } from './postAudience';

export interface XPost {
  id: string;
  author: string;
  name: string;
  createdAt: number;
  text: string;
  link: string;
  image: string;
  replyCount: number;
  likeCount: number;
  shareCount?: number;
  reactionKinds?: Readonly<Record<string, number>>;
  inReplyTo: string;
  isRepost: boolean;
  media: XMedia[];
  quoteMedia: XMedia[];
  picks?: PostPicks;
  heading?: string;
  title?: string;
  preview?: true;
  card?: PostCard;
  audience?: PostAudience;
}

export interface PostPick {
  link: string;
  number: number;
  media: XMedia;
  linked: boolean;
}

export interface PostPicks {
  items: PostPick[];
  all: string;
  account?: {
    cover: string;
    allCount: number;
    stories?: { count: number; link: string };
    analyze: string;
  };
}

export interface XVideoVariant {
  url: string;
  bitrate: number;
  width: number;
  height: number;
  sizeBytes?: number;
  headers?: Record<string, string>;
  redirectHosts?: readonly string[];
  stream?: PostStream;
}

export interface PostStream {
  site: string;
  video: SegmentPlan;
  audio?: SegmentPlan;
  hosts: readonly string[];
}

export interface XMedia {
  kind: 'photo' | 'video' | 'gif';
  image: string;
  width: number;
  height: number;
  durationMs: number;
  variants: XVideoVariant[];
  copies?: PhotoCopy[];
}

export interface XThread {
  focal: XPost;
  replies: XPost[];
  cut?: true;
  account?: { text: string; posts: number };
  pushes?: PushThread;
}

export interface PushLine {
  tag: '推' | '噓' | '→';
  user: string;
  text: string;
  at: number;
}

export interface UnreadPushes {
  after: number;
  count: number;
  tally: { push: number; boo: number; arrow: number };
}

export interface PushThread {
  board: string;
  title: string;
  body: string;
  lines: PushLine[];
  unread?: UnreadPushes;
}
