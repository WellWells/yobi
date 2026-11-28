/**
 * Reads one link's text. A Google News link goes to its article, a post site to its own reader, any
 * other page takes the plain request first and a hidden window when that one is refused or holds
 * next to nothing. Takes its network as parameters; the real ones are in pageReadLive.ts.
 *
 * Sites change, so not finding the text is an ordinary outcome, not a fault: a layout that moved
 * falls through to the next way of reading and is logged by name, and when nothing works the caller
 * gets a `PageReadError` that says so. Nothing that goes wrong on a page may end the run. Only the
 * user's Stop travels through unchanged.
 */
import { matchLink, postReadsAsPage, siteLabel } from '../../shared/linkSites/rows';
import { findPageSite, googleNewsArticleId, isWebLink, type PageSite } from '../../shared/pageSites';
import { PrivateAddressRefusedError } from '../net/publicWebScope';
import { isVerificationWall, verificationWallMessage } from '../net/verificationWall';
import { MIN_ARTICLE_CHARS } from '../search/pageText';
import { GoogleNewsLinkError } from './googleNewsLink';
import { readBySite } from './readers';
import { apiReaderFor, attachmentAddress, isApiFailure, isUsableMore, moreAddresses, pageOfApiAnswer, pageOfAttachment, pageOfMoreAnswers, type PageApiReader } from './readers/api';
import { extractPageText, extractPlainText, type PageText } from './pageExtract';
import { readPdfText } from '../flow/skills/pdfText';
import { FlowUserError } from '../flow/userError';
import { MAX_CONTENT_CHARS } from '../urlParser';
import { archivedCopyOf, archiveLookupAddress, rawSnapshotAddress, snapshotAddress, snapshotDay, type ArchivedCopy } from './webArchive';

export type PageFailure = 'not-a-page' | 'video' | 'private' | 'missing' | 'walled' | 'sign-in' | 'refused' | 'no-text' | 'unreachable' | 'post' | 'subscribers';

export class PageReadError extends Error {
  /** `gone`: the site says the page is no longer there, or its name no longer resolves. */
  constructor(readonly reason: PageFailure, message: string, readonly gone = false) {
    super(message);
    this.name = 'PageReadError';
  }
}

export interface PageRead extends PageText {
  /** The site, as the table or the page names it. */
  site: string;
  /** Where the text was read, after Google News and any redirect. */
  url: string;
  /** The whole of what it is, so it can go out as it stands; anything else needs a model to judge. */
  complete: boolean;
  /** The site's own media for this post. Empty for an article: `og:image` can sit on any host and is often the wrong picture. */
  images: readonly string[];
  /** The post alone, on a page whose `text` goes on with its replies. */
  mainText?: string;
  /** How many replies the page says it has, which can be more than it shows. */
  replyCount?: number;
  /** Read from the Internet Archive, the site no longer having it: the day the copy was taken and where to open it. */
  archived?: { day: string; url: string };
}

interface RawAnswer {
  status: number;
  text: string;
  finalUrl: string;
  headers?: Readonly<Record<string, string>>;
}

export interface PageReaderDeps {
  fetchPage: (url: string, signal?: AbortSignal) => Promise<RawAnswer>;
  /** The page as a window draws it, the address the window ended on, and its document's HTTP status when known. */
  renderPage: (url: string, signal?: AbortSignal) => Promise<{ html: string; finalUrl: string; status?: number }>;
  resolveGoogleNews: (id: string, signal?: AbortSignal) => Promise<string>;
  /** A post site's own reader, signed out; null when the link is no post of one. */
  readPost: (url: string, signal?: AbortSignal) => Promise<PageRead | null>;
  /** A file as bytes, for an API reader whose answer links one; without it the answer's page stands. */
  fetchFile?: (url: string, signal?: AbortSignal) => Promise<{ status: number; bytes: Uint8Array }>;
  /** The interface language (`zh-TW`), for a reader that also asks for what is written in it. */
  locale?: () => string;
  log: (line: string) => void;
}

/** A whole path segment: a story about it is `/sign-in-with-apple`. */
const SIGN_IN_SEGMENT = /\/(?:sign[-_]?in|(?:qr)?log[-_]?in|authwall)(?:\.[a-z]{2,5})?(?=[/;]|$)/i;
/** The site's name does not resolve, in Node's words or Chromium's: the request never left. */
const NAME_NOT_FOUND = /\bENOTFOUND\b|ERR_NAME_NOT_RESOLVED|could not resolve host/i;
const HTML_TYPE = /^(?:text\/html|application\/xhtml\+xml)\b/i;
const TEXT_TYPE = /^text\/(?:plain|markdown)\b/i;
/** Shorter than this is a stub or a teaser more often than a story. */
const MIN_COMPLETE_CHARS = 400;
/**
 * A row's own article container holds the story and nothing else, so a short one is a short story:
 * Solidot, IT之家 and Apple's developer news run 200–400 characters whole, as do brief TV news items.
 */
const MIN_SITE_COMPLETE_CHARS = 200;

function reasonText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function nameOf(url: string): string {
  return findPageSite(url)?.name ?? new URL(url).hostname;
}

/** Stop travels through; a refused private address is an answer, not a page that failed to load. */
function rethrowFinal(err: unknown, signal?: AbortSignal): void {
  if (signal?.aborted) throw err;
  if (err instanceof PrivateAddressRefusedError) throw new PageReadError('private', err.message);
}

function signInFailure(url: string): PageReadError {
  return new PageReadError('sign-in', `${nameOf(url)} shows this page to signed-in people only, and this tool reads signed out. Use another source.`);
}

/**
 * A sign-in page, by its address alone: a page may be about signing in. The query does not count
 * (`?ref=/login`, `?back=https://site/login`); an app's own route after the `#` does.
 */
function isSignInAddress(address: string): boolean {
  if (!URL.canParse(address)) return false;
  const { pathname, hash } = new URL(address);
  const route = /^#!?(\/[^?]*)/.exec(hash)?.[1] ?? '';
  return SIGN_IN_SEGMENT.test(pathname) || SIGN_IN_SEGMENT.test(route);
}

/** Sent to sign in: where it ended is a sign-in page and what was asked for is not. */
function sentToSignIn(asked: string, landed: string): boolean {
  return isSignInAddress(landed) && !isSignInAddress(asked);
}

/** The address a failed load names (`ERR_ABORTED (-3) loading 'https://…'`). */
function addressIn(reason: string): string {
  return /https?:\/\/[^\s'"]+/i.exec(reason)?.[0] ?? '';
}

async function articleAddress(url: string, deps: PageReaderDeps, signal?: AbortSignal): Promise<string> {
  const id = googleNewsArticleId(url);
  if (!id) return url;
  try {
    return await deps.resolveGoogleNews(id, signal);
  } catch (err) {
    if (signal?.aborted) throw err;
    if (err instanceof GoogleNewsLinkError && err.reason === 'missing') throw new PageReadError('missing', err.message);
    throw new PageReadError('unreachable', `Cannot open this Google News link: ${reasonText(err)}`);
  }
}

/** A page that cannot be parsed is a page without text, whatever the parser tripped on. */
function tryExtract(html: string, url: string, site: PageSite | null, deps: PageReaderDeps): PageText | null {
  try {
    return extractPageText(html, url, site);
  } catch (err) {
    deps.log(`📄 [PageRead] ${site?.name ?? url} could not be parsed: ${reasonText(err)}`);
    return null;
  }
}

interface WindowRead {
  page: PageText | null;
  walled: boolean;
  signIn: boolean;
  /** The window's document answered a server error: what it drew is the site's error page. */
  serverError?: number;
  /** The HTTP status the window's document answered, when known. */
  status?: number;
}

/** A server error: its page says the site failed, not what the link holds. */
function isServerError(status: number | undefined): status is number {
  return status !== undefined && status >= 500 && status < 600;
}

interface FirstRead {
  page: PageText | null;
  /** The site's own reader took the page: nothing else is needed. */
  own?: PageRead;
  walled: boolean;
  url: string;
  /** What the site answered; 0 when the request itself failed. */
  status: number;
  /** The request failed because the site's name does not resolve: a window would fail the same way. */
  nameGone?: boolean;
}

const PDF_TYPE = /^application\/pdf\b/i;
/** A PDF link's pages read at most: pdf.js runs on the main thread, and a link can be anyone's file. */
const LINK_PDF_MAX_PAGES = 200;

/** A PDF served as one (or as bytes that say so): its text is the page, read from the file. */
function isPdfAnswer(answer: RawAnswer): boolean {
  const type = answer.headers?.['content-type']?.trim() ?? '';
  return PDF_TYPE.test(type) || (/^application\/octet-stream\b/i.test(type) && answer.text.startsWith('%PDF-'));
}

/** A file name from a URL, as written when its percent-encoding is broken (`%E0%A4%A`). */
function decodedName(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * A linked PDF's text, page by page. The bytes come again through `fetchFile` (the page request
 * decoded them as text) under the same public-web scope; nothing is written to disk. pdf.js errors
 * become this tool's own failures.
 */
async function readPdfLink(url: string, deps: PageReaderDeps, signal?: AbortSignal): Promise<PageRead> {
  if (!deps.fetchFile) throw new PageReadError('not-a-page', 'This link is a file (application/pdf), not a web page, so this tool cannot read it.');
  const file = await deps.fetchFile(url, signal);
  const name = nameOf(url);
  if (file.status >= 400) throw new PageReadError('refused', `${name} answered ${file.status} instead of the PDF. Try again later or use another source.`);
  const title = decodedName(new URL(url).pathname.split('/').pop() ?? '') || name;
  let text: string;
  try {
    text = await readPdfText(file.bytes, title, { maxPages: LINK_PDF_MAX_PAGES, maxChars: MAX_CONTENT_CHARS });
  } catch (err) {
    if (!(err instanceof FlowUserError)) throw err;
    const unreadable = err.key === 'flow.error.pdfNoText' || err.key === 'flow.error.pdfFontUnreadable';
    throw new PageReadError(unreadable ? 'no-text' : 'not-a-page', err.message.replace(/^file_read: /, ''));
  }
  const truncated = /\n--- truncated: [^\n]*---$/.test(text);
  return {
    title, author: '', publishedAt: '', text, preview: false, method: 'plain text', siteName: '', truncated,
    selfDeclared: true, site: name, url, complete: !truncated, images: [],
  };
}

function readBody(answer: RawAnswer, url: string, deps: PageReaderDeps): PageText | null {
  const type = answer.headers?.['content-type']?.trim() ?? '';
  if (TEXT_TYPE.test(type)) return extractPlainText(answer.text, url);
  if (type && !HTML_TYPE.test(type)) {
    throw new PageReadError('not-a-page', `This link is a file (${type.split(';')[0]}), not a web page, so this tool cannot read it.`);
  }
  return tryExtract(answer.text, url, findPageSite(url), deps);
}

/**
 * The site's public API for a post, when it has one. A request that fails is the plain read's to
 * try; an answer that says there is nothing to read (a deleted message) ends the read.
 */
async function readThroughApi(url: string, deps: PageReaderDeps, signal?: AbortSignal): Promise<PageRead | null> {
  const api = apiReaderFor(url);
  if (!api) return null;
  let read: ReturnType<typeof pageOfApiAnswer>;
  let body = '';
  try {
    const answer = await deps.fetchPage(api.address, signal);
    body = answer.text;
    if (answer.status >= 400) read = null;
    else if (api.reader.more) {
      const locale = deps.locale?.() ?? '';
      read = pageOfMoreAnswers(api.reader, body, await askMore(api.reader, url, locale, deps, signal), url, locale);
    }
    else read = pageOfApiAnswer(api.reader, body, url);
  } catch (err) {
    rethrowFinal(err, signal);
    deps.log(`📄 [PageRead] API read failed, ${reasonText(err)}`);
    return null;
  }
  if (!read) deps.log(`📄 [PageRead] ${nameOf(url)}'s own reader had nothing to read: reading the page as it is`);
  if (read && isApiFailure(read)) throw new PageReadError(read.failure, read.message);
  return read && (await withAttachment(api.reader, body, read, url, deps, signal));
}

/**
 * The reader's further answers, null for each that failed or that it cannot use: one missing is
 * the reader's to weigh, not the read's end. An answer it turns down is how a site's change shows,
 * so that one is logged as a warning naming the reader.
 */
async function askMore(reader: PageApiReader, url: string, locale: string, deps: PageReaderDeps, signal?: AbortSignal): Promise<Array<string | null>> {
  const name = nameOf(url);
  return Promise.all(moreAddresses(reader, url, locale).map(async (address) => {
    try {
      const answer = await deps.fetchPage(address, signal);
      if (answer.status >= 400) {
        deps.log(`📄 [PageRead] ${name}: ${address} answered ${answer.status}`);
        return null;
      }
      if (isUsableMore(reader, answer.text)) return answer.text;
      deps.log(`⚠️ [PageRead] ${name}: ${address} answered something its reader cannot use — the site's API may have changed (src/main/pageRead/readers/)`);
      return null;
    } catch (err) {
      rethrowFinal(err, signal);
      deps.log(`📄 [PageRead] ${name}: ${address} failed, ${reasonText(err)}`);
      return null;
    }
  }));
}

/** The page the answer's file makes, else the answer's own: a file that fails to come leaves it. */
async function withAttachment(reader: PageApiReader, body: string, page: PageRead, url: string, deps: PageReaderDeps, signal?: AbortSignal): Promise<PageRead> {
  const address = deps.fetchFile ? attachmentAddress(reader, body) : null;
  if (!address || !deps.fetchFile) return page;
  try {
    const file = await deps.fetchFile(address, signal);
    const read = file.status < 400 ? pageOfAttachment(reader, body, file.bytes, url) : null;
    if (!read) deps.log(`📄 [PageRead] the file ${nameOf(url)} links answered ${file.status} with nothing to read`);
    return read ?? page;
  } catch (err) {
    rethrowFinal(err, signal);
    deps.log(`📄 [PageRead] file read failed, ${reasonText(err)}`);
    return page;
  }
}

async function readPlain(url: string, deps: PageReaderDeps, signal?: AbortSignal): Promise<FirstRead> {
  let answer: RawAnswer;
  try {
    answer = await deps.fetchPage(url, signal);
  } catch (err) {
    rethrowFinal(err, signal);
    const reason = reasonText(err);
    deps.log(`📄 [PageRead] plain read failed, ${reason}`);
    return { page: null, url, walled: false, status: 0, nameGone: NAME_NOT_FOUND.test(reason) };
  }
  if (answer.status === 404 || answer.status === 410) throw new PageReadError('missing', 'This page no longer exists on the site.', true);
  const finalUrl = answer.finalUrl || url;
  if (sentToSignIn(url, finalUrl)) throw signInFailure(url);
  if (answer.status < 400 && isPdfAnswer(answer)) return { page: null, own: await readPdfLink(finalUrl, deps, signal), url: finalUrl, walled: false, status: answer.status };
  const own = answer.status < 400 ? readBySite(answer.text, finalUrl) : null;
  if (own) return { page: null, own, url: finalUrl, walled: false, status: answer.status };
  const page = answer.status < 400 ? readBody(answer, finalUrl, deps) : null;
  const walled = isVerificationWall(answer.text, page?.text.length ?? 0);
  if (!page || walled) deps.log(`📄 [PageRead] plain read of ${finalUrl} answered ${answer.status} with ${walled ? 'a verification wall' : 'no text'}`);
  // A wall's text is not the page, however the reader view scores it.
  return { page: walled ? null : page, url: finalUrl, walled, status: answer.status };
}

async function readRendered(url: string, deps: PageReaderDeps, signal?: AbortSignal): Promise<WindowRead> {
  try {
    const { html, finalUrl, status } = await deps.renderPage(url, signal);
    // An app can move itself to its sign-in page after it loads (Discord): its form is not the page.
    if (sentToSignIn(url, finalUrl)) return { page: null, walled: false, signIn: true };
    if (isServerError(status)) {
      deps.log(`📄 [PageRead] window read of ${finalUrl} answered ${status}`);
      return { page: null, walled: false, signIn: false, serverError: status };
    }
    const page = tryExtract(html, url, findPageSite(url), deps);
    const walled = isVerificationWall(html, page?.text.length ?? 0);
    return { page: walled ? null : page, walled, signIn: false, status };
  } catch (err) {
    rethrowFinal(err, signal);
    const reason = reasonText(err);
    deps.log(`📄 [PageRead] window read failed, ${reason}`);
    return { page: null, walled: false, signIn: sentToSignIn(url, addressIn(reason)) };
  }
}

function noteStaleLayout(site: PageSite | null, page: PageText, url: string, deps: PageReaderDeps): void {
  if (site?.body && page.method !== 'site') {
    deps.log(`⚠️ [PageRead] ${site.name}: no article container at ${url}, read by ${page.method} instead — its layout may have changed (src/shared/pageSites.ts)`);
  }
}

/**
 * Why neither read found any text. Only the last answer blames the page: LTN answers 403 for
 * articles it served in other runs, and "the layout may have changed" would send the reader after a
 * problem that is not there. A request that failed outright says the site is not answering, even
 * when the window then opened something: that is the site's error page, not its layout.
 */
function readFailure(plain: FirstRead, rendered: WindowRead | null): PageReadError {
  const name = nameOf(plain.url);
  if (plain.walled || rendered?.walled) return new PageReadError('walled', verificationWallMessage(name));
  if (rendered?.signIn) return signInFailure(plain.url);
  const refusedWith = plain.status >= 400 ? plain.status : rendered?.serverError;
  if (refusedWith) return new PageReadError('refused', `${name} answered ${refusedWith} instead of the page. Try again later or use another source.`);
  if (plain.nameGone) return new PageReadError('unreachable', `${name} no longer answers: its name does not resolve, so the site may have closed. Use another source.`, true);
  if (plain.status === 0) return new PageReadError('unreachable', `${name} could not be reached just now. Try again later or use another source.`);
  return new PageReadError('no-text', `No text found at ${plain.url}. It may be an app that needs a browser, or the site's layout may have changed. Try the browser tool or another source.`);
}

function refuseVideo(url: string): void {
  const match = matchLink(url);
  if (match?.ref.shape !== 'video') return;
  throw new PageReadError('video', `${siteLabel(match.ref.site)} is a video or audio link with no page text: read it with the youtube tool instead.`);
}

/** What a post reader says of a post its site keeps for signed-in people; this tool reads signed out. */
const POST_SIGN_IN_KEYS: ReadonlySet<string> = new Set([
  'flow.error.othersSignedInOnly',
  'flow.error.blueskySignedInOnly',
  'flow.error.linkedInSignIn',
  'flow.error.redditSignIn',
]);

/** Why a post was not read, in this reader's own terms: only `sign-in`, `refused` and `missing` mean the site answered. */
function postFailure(err: unknown, asPage: boolean): PageReadError {
  const key = err instanceof FlowUserError ? err.key : '';
  const message = reasonText(err);
  if (POST_SIGN_IN_KEYS.has(key)) return new PageReadError('sign-in', message);
  if (key === 'flow.error.siteThrottled') return new PageReadError('refused', message);
  if (key === 'flow.error.xPostMissing' && asPage) return new PageReadError('missing', message, true);
  return new PageReadError('post', message);
}

interface PostRead {
  post: PageRead | null;
  /** The post reader was turned away on a site that also has a page to read: what to say if that fails too. */
  refused?: PageReadError;
}

async function readPost(url: string, deps: PageReaderDeps, signal?: AbortSignal): Promise<PostRead> {
  try {
    return { post: await deps.readPost(url, signal) };
  } catch (err) {
    rethrowFinal(err, signal);
    const ref = matchLink(url)?.ref;
    const asPage = ref?.shape === 'post' && postReadsAsPage(ref.site);
    const failure = postFailure(err, asPage);
    if (failure.reason === 'refused' && asPage) return { post: null, refused: failure };
    throw failure;
  }
}

function isComplete(page: PageText): boolean {
  const enough = page.method === 'site' ? MIN_SITE_COMPLETE_CHARS : MIN_COMPLETE_CHARS;
  return page.selfDeclared && !page.preview && !page.truncated && page.text.length >= enough;
}

/** A subscribers' page that gives a reader nothing but the invitation; an opening, whatever its length, is the story's. */
function isSubscribePrompt(page: PageText): boolean {
  return page.preview && page.method === 'whole page' && page.text.length < MIN_ARTICLE_CHARS;
}

/**
 * After the plain read got a server error, a window that drew less than an article, and not in
 * the row's own container, drew the same error page (GitHub's 503: 193 characters) when the
 * window could not say its own status. A window whose document answered below 500 drew the page
 * itself (a challenge passed, a site that turns non-browser requests away), however short.
 */
function isErrorPageAfter(plain: FirstRead, rendered: WindowRead | null, page: PageText): boolean {
  if (rendered?.status !== undefined && !isServerError(rendered.status)) return false;
  return isServerError(plain.status) && page.method !== 'site' && page.text.length < MIN_ARTICLE_CHARS;
}

/** A page the site has, or had: everything but the archive. */
async function readLive(url: string, deps: PageReaderDeps, signal?: AbortSignal): Promise<PageRead> {
  refuseVideo(url);
  const { post, refused } = await readPost(url, deps, signal);
  if (post) return post;
  try {
    return await readAsPage(url, deps, signal);
  } catch (err) {
    throw refused && err instanceof PageReadError ? refused : err;
  }
}

/** A page through its site's API, the plain request or a hidden window. */
async function readAsPage(url: string, deps: PageReaderDeps, signal?: AbortSignal): Promise<PageRead> {
  const viaApi = await readThroughApi(url, deps, signal);
  if (viaApi) return viaApi;
  const plain = await readPlain(url, deps, signal);
  if (plain.own) return plain.own;
  const site = findPageSite(plain.url);
  if (plain.status >= 400 && site?.signedInOnly) throw signInFailure(plain.url);
  // The window is slow (up to 35 s on a page that never settles), so it is for a read that came
  // back with nothing, or with the little an app's shell holds before its script runs. A site whose
  // selector went stale still has its text from the plain read.
  const thin = plain.page?.method === 'whole page' && plain.page.text.length < MIN_ARTICLE_CHARS;
  const rendered = (!plain.page || thin) && !plain.nameGone ? await readRendered(plain.url, deps, signal) : null;
  const shut = rendered?.walled === true || rendered?.signIn === true;
  const page = shut ? null : [plain.page, rendered?.page].reduce((best, next) => (next && next.text.length > (best?.text.length ?? 0) ? next : best), null);
  if (!page || isErrorPageAfter(plain, rendered, page)) throw readFailure(plain, rendered);
  const name = site?.name || page.siteName || new URL(plain.url).hostname;
  if (isSubscribePrompt(page)) throw new PageReadError('subscribers', `${name} shows this page to subscribers only, and this tool reads signed out. Use another source.`);
  noteStaleLayout(site, page, plain.url, deps);
  return { ...page, site: name, url: plain.url, complete: isComplete(page), images: [] };
}

/** An archived copy read like the page itself; null for one with nothing to read, or with a wall or an invitation to subscribe. */
function pageOfCopy(answer: RawAnswer, url: string, deps: PageReaderDeps): PageRead | null {
  const own = readBySite(answer.text, url);
  if (own) return own;
  const page = readBody(answer, url, deps);
  if (!page || isVerificationWall(answer.text, page.text.length) || isSubscribePrompt(page)) return null;
  const name = findPageSite(url)?.name || page.siteName || new URL(url).hostname;
  return { ...page, site: name, url, complete: isComplete(page), images: [] };
}

async function readCopy(copy: ArchivedCopy, url: string, deps: PageReaderDeps, signal?: AbortSignal): Promise<PageRead | null> {
  const day = snapshotDay(copy);
  const answer = await deps.fetchPage(rawSnapshotAddress(copy), signal);
  const page = answer.status < 400 ? pageOfCopy(answer, url, deps) : null;
  if (!page) {
    deps.log(`📄 [PageRead] the Internet Archive's copy of ${url} (${day}) answered ${answer.status} with nothing to read`);
    return null;
  }
  deps.log(`📄 [PageRead] ${url} is gone from its site: read the Internet Archive's copy of ${day}`);
  return { ...page, url, archived: { day, url: snapshotAddress(copy) } };
}

/**
 * The Internet Archive's copy of a page its site no longer has; null when it has none to read. The
 * newest first, and the first one when that is not the whole page: the longer of the two if neither is.
 */
async function readArchived(url: string, deps: PageReaderDeps, signal?: AbortSignal): Promise<PageRead | null> {
  let best: PageRead | null = null;
  let tried = '';
  for (const choice of ['newest', 'first'] as const) {
    const lookup = archiveLookupAddress(url, choice);
    if (!lookup) return null;
    try {
      const found = await deps.fetchPage(lookup, signal);
      const copy = found.status === 200 ? archivedCopyOf(found.text) : null;
      if (!copy) {
        if (choice === 'newest') deps.log(`📄 [PageRead] the Internet Archive has no copy of ${url}`);
        return best;
      }
      // A page copied once is its own first copy.
      if (copy.timestamp === tried) return best;
      tried = copy.timestamp;
      const page = await readCopy(copy, url, deps, signal);
      if (page?.complete) return page;
      if (page && page.text.length > (best?.text.length ?? 0)) best = page;
    } catch (err) {
      if (signal?.aborted) throw err;
      deps.log(`📄 [PageRead] Internet Archive read failed, ${reasonText(err)}`);
      return best;
    }
  }
  return best;
}

/**
 * One link's text; `PageReadError` when it cannot be read. A page its site says is gone, or on a
 * site whose name no longer resolves, is read from the Internet Archive when it has a copy.
 */
export async function readPage(link: string, deps: PageReaderDeps, signal?: AbortSignal): Promise<PageRead> {
  const given = link.trim();
  if (!isWebLink(given)) throw new PageReadError('not-a-page', 'Not a web address: give an http or https link.');
  const url = await articleAddress(given, deps, signal);
  try {
    return await readLive(url, deps, signal);
  } catch (err) {
    if (!(err instanceof PageReadError) || !err.gone) throw err;
    const copy = await readArchived(url, deps, signal);
    if (copy) return copy;
    throw err;
  }
}
