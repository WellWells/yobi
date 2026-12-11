import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { createToolServer, type ToolServer } from '../mcp/inProcessServer';
import { ALSO_NAMED, ENUM_ALIASES } from '../mcp/schemaAliases';
import { SORT_ORDER, type MapReview, type MapReviewSort } from '../mapReviews';
import { fitReviews } from '../mapReviewsFit';
import { TRAVEL_MODES, wallSeconds, type RouteTime, type TravelMode } from './mapsRoute';
import type { MapsService } from './mapsService';
import { listView, placeDetailsView, placeView, routeView } from './mapsViews';

export const MAPS_SERVER_NAME = 'Google Maps';

export const RESULT_MAX_CHARS = 12_000;
const SEARCH_LIMIT_MAX = 20;
const REVIEWS_MAX = 300;
const STOPS_MAX = 8;
const REVIEW_TEXT_MAX_CHARS = 600;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;
const PLACE_INPUT = 'Name with its city, address, "lat,lng", or Google Maps link';
const MODES = Object.keys(TRAVEL_MODES) as TravelMode[];
const SORTS = ['mixed', ...Object.keys(SORT_ORDER)] as ('mixed' | MapReviewSort)[];

export const MAPS_TOOLS: Tool[] = [
  {
    name: 'maps_search',
    description:
      'Find places on Google Maps: shops, restaurants, sights, addresses; near a place, by rating, open now. Put only what to find in "query" and where in "near" (distances are measured from it). Returns rating, review count, address, distance, today\'s hours, phone, website and a link the other maps tools take.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'What to find ("ramen", "parking", a shop name)', [ALSO_NAMED]: ['q', 'keyword', 'text'] },
        near: { type: 'string', description: `Where. ${PLACE_INPUT}`, [ALSO_NAMED]: ['location', 'around', 'center'] },
        radius_m: { type: 'number', description: 'Farthest distance from "near" in metres (default 2000; wider when "near" is a district or city)', [ALSO_NAMED]: ['radius'] },
        min_rating: { type: 'number', description: 'Lowest rating, 1-5' },
        min_reviews: { type: 'number', description: 'Fewest reviews' },
        open_now: { type: 'boolean', description: 'Only places open at this moment' },
        limit: { type: 'number', description: `Max places (default 10, at most ${SEARCH_LIMIT_MAX})` },
        offset: { type: 'number', description: 'next_offset of the previous result, for more' },
      },
      required: ['query'],
    },
    annotations: { title: 'Find places', ...READ_ONLY },
  },
  {
    name: 'maps_place',
    description:
      'One place on Google Maps in detail: opening hours for the next seven days (a day set for one date only says so), phone, website, stars, accessibility. Also how many reviews gave each star and the topics reviewers mention most. For what they say, use maps_reviews.',
    inputSchema: {
      type: 'object',
      properties: { place: { type: 'string', description: PLACE_INPUT, [ALSO_NAMED]: ['url', 'link', 'name', 'query'] } },
      required: ['place'],
    },
    annotations: { title: 'Read a place', ...READ_ONLY },
  },
  {
    name: 'maps_reviews',
    description:
      'Read a place\'s Google Maps reviews: stars, date, text and the owner\'s reply, up to 300 read at once. "mention" keeps only reviews containing one of the words: use it for a specific question (parking, noise). The result says how many were read and how many are shown.',
    inputSchema: {
      type: 'object',
      properties: {
        place: { type: 'string', description: PLACE_INPUT, [ALSO_NAMED]: ['url', 'link', 'name'] },
        sort: {
          type: 'string',
          enum: SORTS,
          description: 'mixed (default) = newest + lowest + highest rated',
          [ENUM_ALIASES]: {
            'lowest rating': 'lowest', 'lowest rated': 'lowest', worst: 'lowest', negative: 'lowest',
            'highest rating': 'highest', 'highest rated': 'highest', best: 'highest', positive: 'highest',
            'most relevant': 'relevant', relevance: 'relevant', latest: 'newest', recent: 'newest', 'most recent': 'newest',
          },
        },
        count: { type: 'number', description: `Reviews to read (default 100, at most ${REVIEWS_MAX})`, [ALSO_NAMED]: ['limit', 'max'] },
        mention: {
          type: 'array',
          items: { type: 'string' },
          description: 'Keep reviews containing any of these words, in the reviewers\' language with variants (["停車", "車位"])',
        },
      },
      required: ['place'],
    },
    annotations: { title: 'Read reviews', ...READ_ONLY },
  },
  {
    name: 'maps_route',
    description:
      'Routes between places on Google Maps: time, distance, traffic, public-transport rides, fares. Every answer also has "minutes_by_mode", so one call compares driving with the train. Times are local to the starting point. Not for train delays or seat fares.',
    inputSchema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: PLACE_INPUT, [ALSO_NAMED]: ['origin', 'start'] },
        to: { type: 'string', description: PLACE_INPUT, [ALSO_NAMED]: ['destination', 'end'] },
        stops: { type: 'array', items: { type: 'string' }, description: `Stops on the way, in order (at most ${STOPS_MAX}; not with transit)`, [ALSO_NAMED]: ['waypoints', 'via'] },
        mode: {
          type: 'string',
          enum: MODES,
          description: 'Default drive',
          [ENUM_ALIASES]: {
            driving: 'drive', car: 'drive', motorcycle: 'scooter', motorbike: 'scooter', two_wheeler: 'scooter',
            'public transport': 'transit', train: 'transit', bus: 'transit', walking: 'walk', foot: 'walk', bicycling: 'bike', bicycle: 'bike', cycling: 'bike',
          },
          [ALSO_NAMED]: ['travel_mode'],
        },
        depart_at: { type: 'string', description: 'YYYY-MM-DD HH:MM; default now', [ALSO_NAMED]: ['departure_time'] },
        arrive_by: { type: 'string', description: 'YYYY-MM-DD HH:MM, instead of depart_at; transit only', [ALSO_NAMED]: ['arrival_time'] },
      },
      required: ['from', 'to'],
    },
    annotations: { title: 'Plan a route', ...READ_ONLY },
  },
  {
    name: 'maps_list',
    description:
      'Every place in a saved Google Maps list someone shared by link: name, note, address, link. The list must be shared publicly. Returns no ratings: use maps_place on the ones that matter.',
    inputSchema: {
      type: 'object',
      properties: { link: { type: 'string', description: 'The list\'s share link', [ALSO_NAMED]: ['url', 'list'] } },
      required: ['link'],
    },
    annotations: { title: 'Read a shared list', ...READ_ONLY },
  },
];

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Missing required argument: ${field}`);
  return value.trim();
}

function numberOf(value: unknown): number | undefined {
  const parsed = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : undefined;
}

function limitOf(value: unknown, fallback: number, max: number, min = 1): number {
  return Math.min(Math.max(Math.floor(numberOf(value) ?? fallback), min), max);
}

function wordsOf(value: unknown): string[] {
  const words = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,，、|]/) : [];
  return words.filter((word): word is string => typeof word === 'string').map((word) => word.trim()).filter(Boolean);
}

function fittedCount<T>(items: readonly T[], view: (item: T) => unknown): number {
  let room = RESULT_MAX_CHARS - 1_000;
  const cut = items.findIndex((item) => {
    room -= JSON.stringify(view(item)).length + 1;
    return room < 0;
  });
  return cut < 0 ? items.length : Math.max(1, cut);
}

async function search(service: MapsService, args: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
  const near = typeof args.near === 'string' ? args.near.trim() : '';
  const radius = numberOf(args.radius_m);
  const minRating = numberOf(args.min_rating);
  const minReviews = numberOf(args.min_reviews);
  const result = await service.search({
    query: requireString(args.query, 'query'),
    ...(near ? { near } : {}),
    ...(radius && radius > 0 ? { radiusMeters: radius } : {}),
    ...(minRating !== undefined ? { minRating } : {}),
    ...(minReviews !== undefined ? { minReviews } : {}),
    openNow: args.open_now === true || args.open_now === 'true',
    limit: limitOf(args.limit, 10, SEARCH_LIMIT_MAX),
    offset: limitOf(args.offset, 0, 1_000, 0),
  }, signal);
  const note = result.checked === 0
    ? 'Google Maps returned no place. Try other words, or set "near".'
    : result.places.length === 0 ? `None of the ${result.checked} places checked met the conditions. That is not all there is: loosen one, or widen radius_m.` : '';
  return {
    ...(result.near ? { near: { name: result.near.name, address: result.near.address, radius_m: result.near.radiusMeters } } : {}),
    checked: result.checked,
    places: result.places.map(placeView),
    ...(result.nextOffset === null ? {} : { next_offset: result.nextOffset }),
    ...(note ? { note } : {}),
  };
}

async function place(service: MapsService, args: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
  const { place: found, others } = await service.place(requireString(args.place, 'place'), signal);
  return {
    ...placeDetailsView(found),
    ...(others.length > 0 ? { other_matches: others.map(({ name, address, link }) => ({ name, address, link })) } : {}),
  };
}

function starCounts(reviews: readonly MapReview[]): Record<string, number> {
  return Object.fromEntries([5, 4, 3, 2, 1].map((star) => [star, reviews.filter((review) => review.rating === star).length]));
}

async function reviews(service: MapsService, args: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
  const sort = SORTS.find((option) => option === args.sort) ?? 'mixed';
  const result = await service.reviews(requireString(args.place, 'place'), { sort, count: limitOf(args.count, 100, REVIEWS_MAX) }, signal);
  const words = wordsOf(args.mention);
  const matches = result.reviews.filter(({ text }) => text
    && (words.length === 0 || words.some((word) => text.toLowerCase().includes(word.toLowerCase()))));
  const clip = (text: string): string => (text.length > REVIEW_TEXT_MAX_CHARS ? `${text.slice(0, REVIEW_TEXT_MAX_CHARS)}…` : text);
  const shown = fitReviews(
    matches.map(({ rating, date, text, reply }) => ({ rating, date, text: clip(text), ...(reply ? { reply: clip(reply) } : {}) })),
    RESULT_MAX_CHARS - 1_000,
    (text) => text.length,
  );
  return {
    place: result.place,
    link: result.placeUrl,
    sort,
    read: result.reviews.length,
    stars_of_read: starCounts(result.reviews),
    ...(words.length > 0 ? { mention: words, mentioning: matches.length } : { with_text: matches.length }),
    shown: shown.length,
    reviews: shown,
    ...(result.reviews.length === 0 ? { note: 'Google returned no reviews for this place.' } : {}),
  };
}

function timeOf(args: Record<string, unknown>, mode: TravelMode): RouteTime | undefined {
  const arrive = typeof args.arrive_by === 'string' && args.arrive_by.trim() ? args.arrive_by : '';
  const depart = typeof args.depart_at === 'string' ? args.depart_at.trim() : '';
  if (arrive && mode !== 'transit') throw new Error('arrive_by works with transit only. For this mode pass depart_at.');
  const value = arrive || depart;
  if (!value || value.toLowerCase() === 'now') return undefined;
  const seconds = wallSeconds(value);
  if (seconds === null) throw new Error(`Not a time: "${value}". Write YYYY-MM-DD HH:MM, local to the starting point.`);
  return { kind: arrive ? 'arrive' : 'depart', wallSeconds: seconds };
}

async function route(service: MapsService, args: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
  const mode = MODES.find((option) => option === args.mode) ?? 'drive';
  const between = wordsOf(Array.isArray(args.stops) ? args.stops : []);
  if (between.length > STOPS_MAX) throw new Error(`At most ${STOPS_MAX} stops on the way.`);
  if (mode === 'transit' && between.length > 0) {
    throw new Error('Google Maps plans public transport between two places only. Ask for each part on its own.');
  }
  const time = timeOf(args, mode);
  const answer = await service.route({
    stops: [requireString(args.from, 'from'), ...between, requireString(args.to, 'to')],
    mode,
    ...(time ? { time } : {}),
  }, signal);
  return routeView(answer, mode);
}

async function list(service: MapsService, args: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
  const shared = await service.list(requireString(args.link, 'link'), signal);
  const shown = fittedCount(shared.places, listView);
  return {
    title: shared.title,
    ...(shared.description ? { description: shared.description } : {}),
    total: shared.places.length,
    shown,
    places: shared.places.slice(0, shown).map(listView),
    ...(shared.places.length === 0 ? { note: 'The list is empty or no longer shared.' } : {}),
  };
}

const HANDLERS: Readonly<Record<string, typeof search>> = {
  maps_search: search, maps_place: place, maps_reviews: reviews, maps_route: route, maps_list: list,
};

export function createMapsMcpServer(service: MapsService): ToolServer {
  return createToolServer({
    name: MAPS_SERVER_NAME,
    tools: MAPS_TOOLS,
    dispatch: async (name, args, signal) => {
      const handler = HANDLERS[name];
      if (!handler) throw new Error(`Unknown tool: ${name}`);
      return handler(service, args, signal);
    },
  });
}
