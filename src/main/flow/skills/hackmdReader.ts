import { sendLog } from '../../helpers';
import { fetchRawResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { isHackmdHost, parseHackmdUrl } from '../../../shared/linkSites/hackmdLinks';
import { FlowUserError } from '../userError';
import { hackmdAsksSignIn, hackmdNote, hackmdPhoto, isHackmdUpload } from './hackmdPosts';
import type { PostLink, SiteReadOptions } from './postReader';
import { NAVIGATION_HEADERS, resolveShortLink, stayOnHosts } from './siteFetch';
import type { XMedia, XThread } from './xPosts';
import type { XRead } from './xReader';

const UPLOAD_STORE = /^hackmd-[a-z0-9-]+\.s3[.-][a-z0-9.-]*amazonaws\.com$/;
const AT_ONCE = 6;

async function keptAt(url: string, signal: AbortSignal | undefined): Promise<string> {
  try {
    const to = await resolveShortLink(url, signal);
    if (!to) return '';
    const target = new URL(to, url);
    return target.protocol === 'https:' && UPLOAD_STORE.test(target.hostname) ? target.toString() : '';
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`📝 [HackMD] An upload did not say where it is kept: ${err instanceof Error ? err.message : String(err)}`);
    return '';
  }
}

async function withUploadsKept(media: readonly XMedia[], signal: AbortSignal | undefined): Promise<XMedia[]> {
  const kept: XMedia[] = [];
  for (let start = 0; start < media.length; start += AT_ONCE) {
    const batch = await Promise.all(media.slice(start, start + AT_ONCE).map(async (item) => {
      if (!isHackmdUpload(item.image)) return item;
      const at = await keptAt(item.image, signal);
      return at ? hackmdPhoto(at) : null;
    }));
    kept.push(...batch.filter((item): item is XMedia => item !== null));
  }
  return kept;
}

export async function readHackmdThread({ url }: Pick<PostLink, 'url'>, { signal }: Pick<SiteReadOptions, 'signal'>): Promise<XRead<XThread>> {
  const link = parseHackmdUrl(url);
  if (!link) return { status: 400, value: null };
  const { status, text } = await fetchRawResponse(link.url, {
    headers: { ...NAVIGATION_HEADERS, 'User-Agent': userAgentForUrl(link.url) },
    validateRedirectHost: stayOnHosts('HackMD', isHackmdHost),
    signal,
  });
  if (status === 403 && hackmdAsksSignIn(text)) {
    sendLog(`📝 [HackMD] ${link.id} is private: HackMD asks a visitor to sign in (HTTP 403)`);
    throw new FlowUserError('flow.error.hackmdPrivate', { url: link.url }, `HackMD shows this note only to accounts it is shared with (HTTP 403 with its sign-in page): ${link.url}`);
  }
  if (status !== 200) {
    sendLog(`📝 [HackMD] ${link.id} not shown (HTTP ${status})`);
    return { status, value: null };
  }
  const note = hackmdNote(text, link);
  if (!note) {
    sendLog(`📝 [HackMD] ${link.id}: the page holds no note the reader knows (the site may have changed its layout)`);
    return { status: 200, value: null };
  }
  const media = await withUploadsKept(note.media, signal);
  const focal = { ...note, media, image: media[0]?.image ?? '' };
  sendLog(`📝 [HackMD] Read ${focal.id} — ${focal.text.length} characters, ${media.length} picture(s)`);
  return { status: 200, value: { focal, replies: [] } };
}
