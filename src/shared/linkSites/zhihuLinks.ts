/*
 * Zhihu links: an answer (`/question/<q>/answer/<a>`, or `/answer/<a>` alone, which Zhihu redirects
 * to the long form), a question, a column article (`zhuanlan.zhihu.com/p/<id>`), a pin and a video
 * (`/zvideo/<id>`). Also the address a pin's own data names its video by
 * (`/video/immersion/feed/<pin>?object_type=pin`), the search copy of an article
 * (`/tardis/<channel>/art/<id>`), and the outgoing-link page when it points at one of these.
 *
 * Every id is a number kept as text (a pin's is past 2^53). People, columns, topics, searches and
 * the paid library are not this row's. Query parameters are dropped; the link is rebuilt.
 */

export type ZhihuKind = 'answer' | 'question' | 'article' | 'pin' | 'zvideo';

export interface ZhihuLink {
  kind: ZhihuKind;
  id: string;
  /** Always empty: no Zhihu link names its author. */
  author: string;
  url: string;
}

const MAIN_HOSTS = new Set(['www.zhihu.com', 'zhihu.com', 'm.zhihu.com', 'www2.zhihu.com']);
const ARTICLE_HOST = 'zhuanlan.zhihu.com';
/** Zhihu's "you are leaving" page: its `target` is the link. */
const OUTGOING_HOST = 'link.zhihu.com';

const ID = '([1-9]\\d{0,19})';
const ANSWER = new RegExp(`^/question/${ID}/answer/${ID}/?$`);
const ANSWER_ALONE = new RegExp(`^/answer/${ID}/?$`);
/** A question's own page, or one of its answer lists (`/answers/updated`). */
const QUESTION = new RegExp(`^/question/${ID}(?:/answers/\\w+)?/?$`);
const ARTICLE = new RegExp(`^/p/${ID}/?$`);
const PIN = new RegExp(`^/pin/${ID}/?$`);
const ZVIDEO = new RegExp(`^/zvideo/${ID}/?$`);
const PIN_VIDEO = new RegExp(`^/video/immersion/feed/${ID}/?$`);
const ARTICLE_COPY = new RegExp(`^/tardis/\\w+/art/${ID}/?$`);

/** The address a Zhihu item is read at. An answer's question may be unknown (`/answer/<id>`). */
export function zhihuUrl(kind: ZhihuKind, id: string, questionId = ''): string {
  if (kind === 'article') return `https://${ARTICLE_HOST}/p/${id}`;
  if (kind === 'answer') return questionId ? `https://www.zhihu.com/question/${questionId}/answer/${id}` : `https://www.zhihu.com/answer/${id}`;
  return `https://www.zhihu.com/${kind}/${id}`;
}

function link(kind: ZhihuKind, id: string, questionId = ''): ZhihuLink {
  return { kind, id, author: '', url: zhihuUrl(kind, id, questionId) };
}

function mainSiteLink(url: URL): ZhihuLink | null {
  const path = url.pathname;
  const answer = ANSWER.exec(path);
  if (answer) return link('answer', answer[2], answer[1]);
  const alone = ANSWER_ALONE.exec(path);
  if (alone) return link('answer', alone[1]);
  const question = QUESTION.exec(path);
  if (question) return link('question', question[1]);
  const pin = PIN.exec(path) ?? (url.searchParams.get('object_type') === 'pin' ? PIN_VIDEO.exec(path) : null);
  if (pin) return link('pin', pin[1]);
  const zvideo = ZVIDEO.exec(path);
  if (zvideo) return link('zvideo', zvideo[1]);
  const copy = ARTICLE_COPY.exec(path);
  return copy ? link('article', copy[1]) : null;
}

function parse(raw: string, followOutgoing: boolean): ZhihuLink | null {
  const trimmed = raw.trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  if (MAIN_HOSTS.has(host)) return mainSiteLink(url);
  if (host === ARTICLE_HOST) {
    const article = ARTICLE.exec(url.pathname);
    return article ? link('article', article[1]) : null;
  }
  // One step: an outgoing link to another outgoing link is nobody's.
  if (host === OUTGOING_HOST && followOutgoing) return parse(url.searchParams.get('target') ?? '', false);
  return null;
}

/**
 * A Zhihu link this row reads; null for anything else. http(s) with no user, password or port; the
 * scheme may be left out, as every post row takes it.
 */
export function parseZhihuUrl(raw: string): ZhihuLink | null {
  return parse(raw, true);
}
