import { load } from 'cheerio';
import { extractPageText } from '../pageExtract';
import type { PageRead } from '../pageReader';
import type { PageApiReader } from './api';
import { readerPage, type ReaderReply } from './readerPage';
import { detailsAddress, steamDetailsOf } from './steamDetails';

const STORE_HOST = 'store.steampowered.com';
const APP_PATH = /^\/app\/(\d{1,10})(?:\/|$)/;
export const MIN_HOURS_PLAYED = 2;
export const MOST_HELPFUL_POSITIVE = 8;
export const MOST_HELPFUL_NEGATIVE = 3;
const COUNTS_ONLY = 1;
const REVIEW_MAX_CHARS = 1_500;
const BBCODE = /\[\/?(?:h[1-6]|b|i|u|s|strike|spoiler|noparse|hr|list|olist|\*|quote|code|table|tr|th|td|url|img|previewyoutube)(?:=[^\]]*)?\]/gi;

const STEAM_LANGUAGES: Readonly<Record<string, string>> = {
  en: 'english', ja: 'japanese', ko: 'koreana', th: 'thai', bg: 'bulgarian', cs: 'czech', da: 'danish', de: 'german',
  el: 'greek', es: 'spanish', fr: 'french', it: 'italian', id: 'indonesian', hu: 'hungarian', nl: 'dutch', no: 'norwegian',
  nb: 'norwegian', pl: 'polish', pt: 'portuguese', ro: 'romanian', ru: 'russian', fi: 'finnish', sv: 'swedish', tr: 'turkish',
  vi: 'vietnamese', uk: 'ukrainian', ar: 'arabic',
};

export function steamLanguageOf(locale: string): string | null {
  let tag: Intl.Locale;
  try {
    tag = new Intl.Locale(locale).maximize();
  } catch {
    return null;
  }
  if (tag.language === 'zh') return tag.script === 'Hant' ? 'tchinese' : 'schinese';
  if (tag.language === 'pt' && tag.region === 'BR') return 'brazilian';
  if (tag.language === 'es' && tag.region !== 'ES') return 'latam';
  return STEAM_LANGUAGES[tag.language] ?? null;
}

function appIdOf(url: URL): string | null {
  return url.hostname.toLowerCase() === STORE_HOST ? APP_PATH.exec(url.pathname)?.[1] ?? null : null;
}

function reviewLanguages(locale: string): string[] {
  const own = steamLanguageOf(locale);
  return own && own !== 'english' ? ['english', own] : ['english'];
}

export function reviewAddress(appId: string, language: string, reviewType: 'all' | 'positive' | 'negative', count: number): string {
  const query = new URLSearchParams({
    filter: 'all', language, review_type: reviewType, purchase_type: 'steam',
    playtime_filter_min: String(MIN_HOURS_PLAYED), playtime_filter_max: '0', playtime_type: 'all',
    filter_offtopic_activity: '1', date_range_type: 'all', day_range: '30', cursor: '*', num_per_page: String(count),
  });
  return `https://${STORE_HOST}/ajaxappreviews/${appId}?${query}`;
}

interface Score {
  positive: number;
  total: number;
}

interface SteamReview {
  recommendationid: string;
  language: string;
  review: string;
  voted_up: boolean;
  votes_up: number;
  timestamp_created: number;
  received_for_free?: boolean;
  refunded?: boolean;
  author: { playtime_at_review?: number; playtime_forever?: number };
}

interface ReviewAnswer {
  score: Score | null;
  reviews: SteamReview[];
}

function scoreOf(positive: unknown, total: unknown): Score | null {
  const shown = { positive: Number(positive), total: Number(total) };
  return Number.isInteger(shown.positive) && Number.isInteger(shown.total) && shown.total > 0 && shown.positive <= shown.total ? shown : null;
}

export function reviewAnswerOf(body: string): ReviewAnswer | null {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(body) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (parsed?.success !== 1 || !Array.isArray(parsed.reviews)) return null;
  const summary = (parsed.query_summary ?? {}) as Record<string, unknown>;
  const reviews = (parsed.reviews as SteamReview[]).filter((review) => typeof review?.review === 'string' && typeof review.voted_up === 'boolean');
  return { score: scoreOf(summary.total_positive, summary.total_reviews), reviews };
}

interface StoreFacts {
  name: string;
  pitch: string;
  overall: Score | null;
  recent: Score | null;
  languages: ReadonlyArray<{ language: string; score: Score }>;
}

export function storeFactsOf(html: string): StoreFacts | null {
  const $ = load(html);
  const raw = $('[data-featuretarget="appreviews"]').first().attr('data-props');
  if (!raw) return null;
  let props: Record<string, unknown>;
  try {
    props = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  const summary = (props.summary_options ?? {}) as Record<string, Record<string, unknown> | undefined>;
  const filters = (props.filter_options ?? {}) as Record<string, unknown>;
  const outliers = Array.isArray(filters.rgLanguageOutliers) ? filters.rgLanguageOutliers as Array<Record<string, unknown>> : [];
  const languages = outliers.flatMap((row) => {
    const score = scoreOf(row.nReviewsPositive, row.nReviews);
    return score && typeof row.strLanguage === 'string' ? [{ language: row.strLanguage, score }] : [];
  });
  const overall = scoreOf(summary.summaryGlobalNoOutliers?.nReviewsPositive, summary.summaryGlobalNoOutliers?.nReviews);
  if (!overall && languages.length === 0) return null;
  return {
    name: typeof props.appname === 'string' ? props.appname : '',
    pitch: $('.game_description_snippet').first().text().trim() || ($('meta[property="og:description"]').attr('content') ?? '').trim(),
    overall,
    recent: scoreOf(summary.summaryRecent?.nReviewsPositive, summary.summaryRecent?.nReviews),
    languages,
  };
}

function shownScore({ positive, total }: Score): string {
  return `${Math.round((positive / total) * 1000) / 10}% positive of ${total.toLocaleString('en-US')}`;
}

function hoursOf(minutes: number | undefined): string {
  const hours = (minutes ?? 0) / 60;
  return `${hours < 10 ? hours.toFixed(1) : Math.round(hours).toLocaleString('en-US')} h played at review`;
}

function reviewText(review: string): string {
  const text = review.replace(BBCODE, '').replace(/\n{3,}/g, '\n\n').trim();
  return text.length > REVIEW_MAX_CHARS ? `${text.slice(0, REVIEW_MAX_CHARS)}…` : text;
}

function replyOf(review: SteamReview): ReaderReply {
  const date = new Date(review.timestamp_created * 1000).toISOString().slice(0, 10);
  return {
    author: review.voted_up ? 'Recommended' : 'Not recommended',
    date: [review.language, hoursOf(review.author?.playtime_at_review), date, `${review.votes_up} found it helpful`].join(' · '),
    text: reviewText(review.review),
  };
}

function chosenReviews(positive: ReadonlyArray<ReviewAnswer | null>, negative: ReadonlyArray<ReviewAnswer | null>): SteamReview[] {
  const seen = new Set<string>();
  const kept = (answers: ReadonlyArray<ReviewAnswer | null>, up: boolean): SteamReview[] => answers.flatMap((answer) => answer?.reviews ?? []).filter((review) => {
    if (review.voted_up !== up || review.received_for_free || review.refunded || !review.review.trim() || seen.has(review.recommendationid)) return false;
    seen.add(review.recommendationid);
    return true;
  });
  return [...kept(positive, true), ...kept(negative, false)];
}

function samplingLine(languages: readonly string[]): string {
  return `Reviews below: up to the ${MOST_HELPFUL_POSITIVE} most helpful positive and the ${MOST_HELPFUL_NEGATIVE} most helpful negative reviews per language (${languages.join(', ')}), written after at least ${MIN_HOURS_PLAYED} hours played and ranked by Steam's helpfulness votes. They are picked by kind, not in proportion: the percentages above are the real split.`;
}

function scoreLines(facts: StoreFacts | null, played: ReadonlyArray<{ language: string; score: Score }>): string {
  const lines: string[] = [];
  if (facts?.overall) lines.push(`Steam user reviews, every language (Steam purchases): ${shownScore(facts.overall)}`);
  if (facts?.recent) lines.push(`Last 30 days: ${shownScore(facts.recent)}`);
  if (facts?.languages.length) {
    lines.push('', 'By review language, any playtime:', ...facts.languages.map(({ language, score }) => `- ${language}: ${shownScore(score)}`));
  }
  if (played.length) {
    lines.push('', `Written after at least ${MIN_HOURS_PLAYED} hours played:`, ...played.map(({ language, score }) => `- ${language}: ${shownScore(score)}`));
  }
  return lines.join('\n');
}

const PER_LANGUAGE = 3;

export function steamPage(html: string, more: ReadonlyArray<string | null>, url: string, locale = ''): PageRead | null {
  const facts = storeFactsOf(html);
  const details = more[0] ? steamDetailsOf(more[0]) : null;
  const languages = reviewLanguages(locale);
  const answers = languages.map((_, index) => more.slice(1 + index * PER_LANGUAGE, 1 + (index + 1) * PER_LANGUAGE).map((body) => (body ? reviewAnswerOf(body) : null)));
  const reviews = chosenReviews(answers.map((answer) => answer[1] ?? null), answers.map((answer) => answer[2] ?? null));
  if (!facts && !details && reviews.length === 0) return null;
  const played = languages.flatMap((language, index) => {
    const score = answers[index]?.[0]?.score;
    return score ? [{ language, score }] : [];
  });
  const $ = load(html);
  const title = facts?.name || details?.name || ($('meta[property="og:title"]').attr('content') ?? '').trim() || $('title').text().trim();
  const about = details?.about ? `About the game (the publisher's description):\n${details.about}` : '';
  const header = [facts?.pitch || details?.pitch || '', details?.lines.join('\n') ?? '', scoreLines(facts, played), about].filter(Boolean).join('\n\n');
  if (reviews.length === 0) {
    const page = details?.about ? null : extractPageText(html, url, null);
    const text = [header, page?.text ?? ''].filter(Boolean).join('\n\n');
    return { ...readerPage({ title, author: '', publishedAt: '', siteName: 'Steam', url, text }), method: 'whole page', complete: false };
  }
  const read = readerPage({
    title,
    author: '',
    publishedAt: '',
    siteName: 'Steam',
    url,
    text: `${header}\n\n${samplingLine(languages)}`,
    replies: reviews.map(replyOf),
    replyCount: facts?.overall?.total ?? played[0]?.score.total,
  });
  return { ...read, complete: false };
}

function moreAddresses(url: URL, locale: string): string[] {
  const appId = appIdOf(url);
  if (!appId) return [];
  const languages = reviewLanguages(locale);
  return [
    detailsAddress(appId, languages[languages.length - 1]),
    ...languages.flatMap((language) => [
      reviewAddress(appId, language, 'all', COUNTS_ONLY),
      reviewAddress(appId, language, 'positive', MOST_HELPFUL_POSITIVE),
      reviewAddress(appId, language, 'negative', MOST_HELPFUL_NEGATIVE),
    ]),
  ];
}

export const steamReader: PageApiReader = {
  answer: 'html',
  address(url) {
    const appId = appIdOf(url);
    return appId ? `https://${STORE_HOST}/app/${appId}/` : null;
  },
  read: (answer, url) => (typeof answer === 'string' ? steamPage(answer, [], url) : null),
  more: {
    addresses: moreAddresses,
    usable: (body) => reviewAnswerOf(body) !== null || steamDetailsOf(body) !== null,
    read: (answer, more, url, locale) => (typeof answer === 'string' ? steamPage(answer, more, url, locale) : null),
  },
};
