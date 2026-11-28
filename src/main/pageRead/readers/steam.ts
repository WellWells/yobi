import { load } from 'cheerio';
import { extractPageText } from '../pageExtract';
import type { PageRead } from '../pageReader';
import type { PageApiReader } from './api';
import { readerPage, type ReaderReply } from './readerPage';
import { detailsAddress, steamDetailsOf } from './steamDetails';

/**
 * A Steam store page, read for what its players say. The page's text is the publisher's pitch, and
 * the one score it shows is for the language it is shown in, which can differ widely from the
 * English one. Its review widget carries every language's score in its props, and the reviews come
 * from the store's own `ajaxappreviews` (the `appreviews?json=1` address answers 302 to the home
 * page).
 *
 * The reviews asked for are those written after the refund window, in English and in the interface
 * language: the most helpful positive ones first, then the most helpful negative ones. Steam's own
 * "most helpful" list leans negative, so the two kinds are asked for apart, in a fixed ratio the text states
 * next to the real split. The store's `api/appdetails` adds what a buyer looks for: price, release
 * date, who made it, genres, languages and the publisher's own description. A store page is read
 * for what all this adds up to, which is a model's to say, so the read is never forwarded as it stands.
 */
const STORE_HOST = 'store.steampowered.com';
const APP_PATH = /^\/app\/(\d{1,10})(?:\/|$)/;
/** Steam refunds a game played under two hours: a review written later is from someone who kept it. */
export const MIN_HOURS_PLAYED = 2;
export const MOST_HELPFUL_POSITIVE = 8;
export const MOST_HELPFUL_NEGATIVE = 3;
/** The fewest reviews a request can ask for, to have its counts: 0 means Steam's default of 20. */
const COUNTS_ONLY = 1;
const REVIEW_MAX_CHARS = 1_500;
/** Steam's own formatting tags; the words between them are the review's. */
const BBCODE = /\[\/?(?:h[1-6]|b|i|u|s|strike|spoiler|noparse|hr|list|olist|\*|quote|code|table|tr|th|td|url|img|previewyoutube)(?:=[^\]]*)?\]/gi;

/** Steam's review language for the languages it names differently from their code. */
const STEAM_LANGUAGES: Readonly<Record<string, string>> = {
  en: 'english', ja: 'japanese', ko: 'koreana', th: 'thai', bg: 'bulgarian', cs: 'czech', da: 'danish', de: 'german',
  el: 'greek', es: 'spanish', fr: 'french', it: 'italian', id: 'indonesian', hu: 'hungarian', nl: 'dutch', no: 'norwegian',
  nb: 'norwegian', pl: 'polish', pt: 'portuguese', ro: 'romanian', ru: 'russian', fi: 'finnish', sv: 'swedish', tr: 'turkish',
  vi: 'vietnamese', uk: 'ukrainian', ar: 'arabic',
};

/** Steam's name for the language of an interface locale (`zh-TW` → `tchinese`); null for one it has no reviews in. */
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

/** English first, the mainstream, then the reader's own language when it is another. */
function reviewLanguages(locale: string): string[] {
  const own = steamLanguageOf(locale);
  return own && own !== 'english' ? ['english', own] : ['english'];
}

/** The store's own review request, as its review widget sends it. */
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

/** What one review request answered; null for anything else (a redirect to the home page, a changed shape). */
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
  /** Steam purchases, every language. */
  overall: Score | null;
  recent: Score | null;
  languages: ReadonlyArray<{ language: string; score: Score }>;
}

/** What the store page's review widget and header say; null for a page without the widget (moved, age check). */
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

/**
 * The reviews worth reading, once each and each where it belongs (a negative request is no place
 * for a positive one): every positive one first, then every negative one. A key handed out or a
 * refunded copy says little of the game.
 */
function chosenReviews(positive: ReadonlyArray<ReviewAnswer | null>, negative: ReadonlyArray<ReviewAnswer | null>): SteamReview[] {
  const seen = new Set<string>();
  const kept = (answers: ReadonlyArray<ReviewAnswer | null>, up: boolean): SteamReview[] => answers.flatMap((answer) => answer?.reviews ?? []).filter((review) => {
    if (review.voted_up !== up || review.received_for_free || review.refunded || !review.review.trim() || seen.has(review.recommendationid)) return false;
    seen.add(review.recommendationid);
    return true;
  });
  return [...kept(positive, true), ...kept(negative, false)];
}

/** How the reviews below were picked, so the model weighs them against the real split and not by their count. */
function samplingLine(languages: readonly string[]): string {
  return `Reviews below: up to the ${MOST_HELPFUL_POSITIVE} most helpful positive and the ${MOST_HELPFUL_NEGATIVE} most helpful negative reviews per language (${languages.join(', ')}), written after at least ${MIN_HOURS_PLAYED} hours played and ranked by Steam's helpfulness votes. They are picked by kind, not in proportion: the percentages above are the real split.`;
}

/** The numbers, in plain lines a model reads: no wording of Yobi's reaches a person, the read is never forwarded. */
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

/** The requests each language makes, in order: its counts alone, its positive reviews, its negative ones. */
const PER_LANGUAGE = 3;

/**
 * The page the store, its details and its reviews make; `more` is in `moreAddresses` order. Each
 * part that did not come is left out: without reviews it is the facts, the scores and the
 * publisher's description (or the page's own text); with nothing but the page, null, and the link
 * is read as a page like any other.
 */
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

/** The store's details, then for each language its counts, its positive reviews and its negative ones. */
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

/** A Steam store page (`store.steampowered.com/app/<id>`): its review widget's scores and the reviews behind them. */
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
