import { fetchRawResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { arr, num, obj, str } from './jsonPick';
import { stayOnHosts } from './siteFetch';

const API_HOST = 'api.zhihu.com';
export const HOT_URL = `https://${API_HOST}/topstory/hot-list?limit=50`;
const stayOnApi = stayOnHosts('Zhihu', (host) => host === API_HOST);
const EXCERPT_CHARS = 200;

export interface ZhihuHotQuestion {
  title: string;
  link: string;
  heat: string;
  answerCount: number;
  excerpt: string;
}

function opening(value: unknown): string {
  const text = str(value).replace(/\s+/g, ' ').trim();
  return text.length > EXCERPT_CHARS ? `${text.slice(0, EXCERPT_CHARS)}…` : text;
}

function hotQuestion(raw: unknown): ZhihuHotQuestion[] {
  const row = obj(raw);
  const target = obj(row?.target);
  const title = str(target?.title).trim();
  const id = /^https?:\/\/(?:api|www)\.zhihu\.com\/questions?\/(\d+)$/.exec(str(target?.url))?.[1];
  if (!title || !id) return [];
  return [{
    title,
    link: `https://www.zhihu.com/question/${id}`,
    heat: str(row?.detail_text).trim(),
    answerCount: num(target?.answer_count),
    excerpt: opening(target?.excerpt),
  }];
}

export function hotQuestions(body: unknown): ZhihuHotQuestion[] {
  return arr(obj(body)?.data).flatMap(hotQuestion);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export async function readZhihuHot(signal?: AbortSignal): Promise<ZhihuHotQuestion[]> {
  const { status, text } = await fetchRawResponse(HOT_URL, {
    headers: { 'User-Agent': userAgentForUrl(HOT_URL), Accept: 'application/json' },
    validateRedirectHost: stayOnApi,
    signal,
  });
  if (status !== 200) throw new Error(`Zhihu refused its hot list (HTTP ${status}). Try again later.`);
  const questions = hotQuestions(parseJson(text));
  if (questions.length === 0) throw new Error('Zhihu gave no hot list this time.');
  return questions;
}
