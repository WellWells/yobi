import { Semaphore } from '../flow/lanes';
import { storyReelsIn } from '../flow/skills/instagramPosts';
import { captureSignedInPage, type CapturedPage } from '../metaSignedInPage';

export type { CapturedPage } from '../metaSignedInPage';

const LOAD_TIMEOUT_MS = 30_000;

const DATA_URL = /^https:\/\/www\.instagram\.com\/(?:graphql\/query|api\/graphql|api\/v1\/)/;
export const TIMELINE_KEY = 'xdt_api__v1__feed__user_timeline_graphql_connection';

const gate = new Semaphore(1);

export function readSignedInPage(url: string, ready: (answers: readonly unknown[]) => boolean, signal?: AbortSignal): Promise<CapturedPage> {
  return gate.runExclusive(() => captureSignedInPage({
    site: 'instagram',
    label: 'Instagram',
    url,
    dataUrl: DATA_URL,
    pageJson: { sjsOnly: true },
    ready,
    loadTimeoutMs: LOAD_TIMEOUT_MS,
    signal,
  }), signal);
}

function hasTimeline(answers: readonly unknown[]): boolean {
  return answers.some((a) => JSON.stringify(a).includes(TIMELINE_KEY));
}

export function readSignedInProfile(author: string, signal?: AbortSignal): Promise<CapturedPage> {
  return readSignedInPage(`https://www.instagram.com/${author}/`, hasTimeline, signal);
}

export function readSignedInStories(url: string, signal?: AbortSignal): Promise<CapturedPage> {
  return readSignedInPage(url, (answers) => storyReelsIn(answers) !== null || hasTimeline(answers), signal);
}
