import {
  PLACE_PHOTOS_MAX, PLACE_REVIEW_COUNTS, PLACE_REVIEW_MAX_CHARS, PLACE_TOPICS_MAX, readPlace,
  type PlaceDay, type PlaceQuery, type PlaceReview, type PlaceWidget,
} from '../../shared/widgets/place';
import { WIDGET_MAX_CHARS } from '../../shared/widgets/turnWidgets';
import { errorText } from '../../shared/errorText';
import type { ApplePlace } from '../appleMaps';
import { config } from '../config';
import { sendLog } from '../helpers';
import { downloadPlacePhotos } from '../mapPhotoDownload';
import { fetchPlaceReviews, type MapReview } from '../mapReviews';
import { placeLink } from './placeNode';
import type { ShownPlace } from './mapsService';
import { askerLocale } from '../askerLanguage';

const EXTRAS_TIMEOUT_MS = 6_000;
const OFFER_GROUPS_MAX = 12;

const clean = (words: string, max: number): string => words.replace(/\s+/g, ' ').trim().slice(0, max);
const said = <K extends string>(key: K, words: string, max: number): Partial<Record<K, string>> => {
  const kept = clean(words, max);
  return (kept ? { [key]: kept } : {}) as Partial<Record<K, string>>;
};
const website = (url: string): { website?: string } => (/^https?:\/\/\S+$/i.test(url) && url.length <= 3_000 ? { website: url } : {});

export function googleWidget({ place, week }: ShownPlace, words: string): PlaceWidget {
  const { coordinate, rating, reviews, stars } = place;
  const days = week.days.slice(0, 7).map(({ weekday, date, slots, special, holiday }): PlaceDay => ({
    w: weekday, s: slots.slice(0, 6).map(({ from, to }) => [from, to]),
    ...(date ? { d: date } : {}), ...(special ? { x: 1 as const } : {}), ...(holiday ? { o: holiday } : {}),
  }));
  return {
    k: 'place', v: 1, r: Date.now(), map: 'google', name: clean(place.name, 400), link: place.link, words,
    ...(coordinate ? { at: [coordinate.lat, coordinate.lng] as [number, number] } : {}),
    ...(place.extentMeters > 0 ? { extent: place.extentMeters } : {}),
    kinds: place.categories.slice(0, 3).map((kind) => clean(kind, 120)).filter(Boolean),
    ...said('address', place.address, 1_000), ...said('phone', place.phone, 120), ...website(place.website), ...said('about', place.description, 4_000),
    ...(rating !== null ? { rating } : {}), ...(reviews !== null ? { count: reviews } : {}), ...(stars.length === 5 ? { stars } : {}),
    topics: place.topics.slice(0, PLACE_TOPICS_MAX).map(({ topic, mentions }) => [clean(topic, 120), mentions]),
    offers: place.amenities.flatMap(({ group, has }): PlaceWidget['offers'] => {
      const named = has.map((one) => clean(one, 120)).filter(Boolean).slice(0, 60);
      return named.length > 0 ? [[clean(group, 120), named]] : [];
    }).slice(0, OFFER_GROUPS_MAX),
    ...(week.zone ? { zone: week.zone } : {}), days,
    ...(place.permanentlyClosed ? { gone: 1 as const } : {}),
    photos: [],
    ...(rating !== null || reviews ? { q: { k: 'place', id: place.id, s: 'relevant', c: PLACE_REVIEW_COUNTS[0] } as PlaceQuery } : {}),
    reviews: [],
  };
}

export function appleWidget(place: ApplePlace, words: string, days: PlaceDay[]): PlaceWidget {
  const { coordinate } = place;
  const name = clean(place.name || place.address, 400);
  return {
    k: 'place', v: 1, r: Date.now(), map: 'apple', name, link: place.placeUrl, words,
    ...(coordinate ? { at: [coordinate.lat, coordinate.lng] as [number, number] } : {}),
    kinds: [clean(place.category, 120)].filter(Boolean),
    ...(place.name ? said('address', place.address, 1_000) : {}), ...said('phone', place.phone, 120), ...website(place.website),
    topics: [], offers: [], days, photos: [], reviews: [],
  };
}

const cut = (words: string): string => {
  const whole = words.trim();
  return whole.length > PLACE_REVIEW_MAX_CHARS ? `${whole.slice(0, PLACE_REVIEW_MAX_CHARS).trimEnd()}…` : whole;
};

export function reviewsWithWords(reviews: readonly MapReview[]): PlaceReview[] {
  return reviews.flatMap(({ author, rating, date, text, reply }): PlaceReview[] => (text.trim() ? [{
    a: clean(author, 200), s: Math.round(Math.min(5, Math.max(0, rating))), d: date, x: cut(text), ...(reply.trim() ? { y: cut(reply) } : {}),
  }] : []));
}

export function fitted(widget: PlaceWidget): PlaceWidget | null {
  let fits = readPlace(widget);
  while (fits && fits.reviews.length > 0 && JSON.stringify(fits).length > WIDGET_MAX_CHARS) fits = { ...fits, reviews: fits.reviews.slice(0, -1) };
  return fits;
}

export async function readReviews({ id, s, c }: PlaceQuery, signal?: AbortSignal): Promise<PlaceReview[]> {
  const { reviews } = await fetchPlaceReviews({ placeId: id, place: '', placeUrl: placeLink(id) }, { sort: s, count: c, hl: askerLocale(), signal });
  return reviewsWithWords(reviews);
}

async function inTime<T>(what: string, read: Promise<T>, missed: T, signal?: AbortSignal): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<T>((resolve) => {
    signal?.addEventListener('abort', () => resolve(missed), { once: true });
    timer = setTimeout(() => { sendLog(`🗺️ Place ${what}: not read in time`); resolve(missed); }, EXTRAS_TIMEOUT_MS);
  });
  try {
    return await Promise.race([read, late]);
  } catch (error) {
    sendLog(`🗺️ Place ${what} not read: ${errorText(error)}`);
    return missed;
  } finally {
    clearTimeout(timer);
  }
}

export async function completedWidget(facts: PlaceWidget, photos: readonly string[], signal?: AbortSignal): Promise<PlaceWidget | null> {
  const [files, reviews] = await Promise.all([
    inTime('photos', downloadPlacePhotos(photos.slice(0, PLACE_PHOTOS_MAX), { hd: config.linkAnalysis?.mapsPhotosHd === true, signal }), [], signal),
    facts.q ? inTime('reviews', readReviews(facts.q, signal), [], signal) : [],
  ]);
  const widget = fitted({ ...facts, photos: files, reviews });
  if (!widget) sendLog(`⚠️ [Widget] place: what was read of "${facts.name}" is not whole`);
  return widget;
}
