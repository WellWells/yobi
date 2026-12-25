import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { NETFLIX_QUERY_MAX_CHARS } from '../../shared/linkSites/netflixLinks';
import { netflixVideoRef } from '../../shared/linkSites/rows';
import type { VideoRef } from '../../shared/linkSites/types';
import { createToolServer, type ToolServer } from '../mcp/inProcessServer';

export const NETFLIX_SERVER_NAME = 'netflix';

export interface NetflixTitleRead {
  title: string;
  durationS: number;
  link: string;
  languages: Array<{ tag: string; name: string }>;
  subtitles: { language: string; text: string } | null;
}

export interface NetflixEpisodeFacts {
  place: string;
  title: string;
  synopsis: string;
  minutes: number;
  link: string;
}

export interface NetflixSeriesRead {
  name: string;
  synopsis: string;
  link: string;
  film: boolean;
  seasons: Array<{ season: number; name: string; year: number; episodes: NetflixEpisodeFacts[] }>;
}

export interface NetflixServiceLike {
  read: (url: string, language: string, signal?: AbortSignal) => Promise<NetflixTitleRead>;
  search: (query: string, signal?: AbortSignal) => Promise<Array<{ title: string; link: string }>>;
  series: (url: string, signal?: AbortSignal) => Promise<NetflixSeriesRead>;
}

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

export const NETFLIX_TOOLS: Tool[] = [
  {
    name: 'netflix_subtitles',
    description:
      'Read one Netflix film or episode: its title, length, every subtitle language it has, and the subtitles of one language as text (what is said, in order). Takes www.netflix.com/watch/<id> or /title/<id>; a series link reads the episode the account is on. `language` is a tag from `languages` (ko, zh-Hant, en-sdh for closed captions); left out, the app\'s language is read when the title has it. Needs the Netflix account signed in under Settings; the video itself is never read.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'The title URL (https://www.netflix.com/watch/<id> or https://www.netflix.com/title/<id>)' },
        language: { type: 'string', description: 'Subtitle language tag, e.g. "en", "ja", "zh-Hant", "en-sdh". Optional.' },
      },
      required: ['url'],
    },
    annotations: { title: 'Read a Netflix title\'s subtitles', ...READ_ONLY },
  },
  {
    name: 'netflix_search',
    description:
      'Search Netflix for films and series by words (a title, a person, a genre), as the signed-in account sees its catalogue: the first titles Netflix lists, each with its name and its link for netflix_series and netflix_subtitles. Netflix lists related titles too, so check the names against what was asked. Needs the Netflix account signed in under Settings.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'What to search for, e.g. "JOJO" or "Squid Game"' },
      },
      required: ['query'],
    },
    annotations: { title: 'Search Netflix titles', ...READ_ONLY },
  },
  {
    name: 'netflix_series',
    description:
      'Look up a Netflix series without playing it: `latest` (the newest episode Netflix streams now, with its place such as S3E10, title, synopsis and link), and every season with its episode count. With `season`, also each episode of that season. Takes the series\' link or any of its episodes\'. Netflix gives no air dates and lists no episode before it can be watched. Needs the Netflix account signed in under Settings.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'A link of the series or of one of its episodes (https://www.netflix.com/title/<id> or https://www.netflix.com/watch/<id>)' },
        season: { type: 'integer', description: 'Also list the episodes of this season, by its `season` number. Optional.' },
      },
      required: ['url'],
    },
    annotations: { title: 'Look up a Netflix series\' episodes', ...READ_ONLY },
  },
];

function titleRef(args: Record<string, unknown>): VideoRef {
  const raw = typeof args.url === 'string' ? args.url.trim() : '';
  const ref = netflixVideoRef(raw);
  if (!ref) {
    throw new Error(`Not a Netflix title URL: '${raw}'. Expected https://www.netflix.com/watch/<id> or https://www.netflix.com/title/<id>.`);
  }
  return ref;
}

const ORDINAL = new Intl.PluralRules('en', { type: 'ordinal' });
const ORDINAL_ENDS: Record<string, string> = { one: 'st', two: 'nd', few: 'rd' };

type Season = NetflixSeriesRead['seasons'][number];

const numberOf = (episode: Season['episodes'][number] | undefined): number => Number(/E(\d+)$/.exec(episode?.place ?? '')?.[1]);

function countedOn(season: Season, seasons: readonly Season[]): { numbering?: string } {
  const count = season.episodes.length;
  const next = numberOf(seasons[seasons.indexOf(season) - 1]?.episodes.at(-1)) + 1;
  if (count === 0 || !season.episodes.every((episode, i) => numberOf(episode) === next + i)) return {};
  const last = next + count - 1;
  return { numbering: `Netflix counts on across the seasons: number ${last} is the ${count}${ORDINAL_ENDS[ORDINAL.select(count)] ?? 'th'} of the ${count} episodes in ${season.name || `season ${season.season}`}` };
}

function seriesAnswer(read: NetflixSeriesRead, wanted: unknown): Record<string, unknown> {
  if (read.film) throw new Error(`"${read.name}" is a film on Netflix: it has no episodes.`);
  const asked = wanted === undefined || wanted === null || wanted === '' ? null : Number(wanted);
  const season = read.seasons.find((s) => s.season === asked);
  if (asked !== null && !season) {
    throw new Error(`"${read.name}" has no season ${String(wanted)} on Netflix (it has: ${read.seasons.map((s) => s.season).join(', ') || 'none yet'}).`);
  }
  const newest = read.seasons.at(-1);
  const latest = newest?.episodes.at(-1) ?? null;
  return {
    title: { name: read.name, synopsis: read.synopsis, link: read.link },
    latest: latest && newest ? { ...latest, ...countedOn(newest, read.seasons) } : null,
    ...(latest ? {} : { latest_note: 'Netflix lists no episode of this series yet.' }),
    total_episodes: read.seasons.reduce((sum, s) => sum + s.episodes.length, 0),
    seasons: read.seasons.map((s) => ({ season: s.season, name: s.name, ...(s.year ? { year: s.year } : {}), episodes: s.episodes.length })),
    ...(season ? { season_episodes: season.episodes } : {}),
  };
}

const NOTHING_FOUND_NOTE = 'Netflix lists no title for these words. Its search takes titles, not questions, and forgives few wrong characters. Most likely a title is misspelt (a character that sounds or looks alike): work out which known title is meant and search for that one, never for pieces of the same words. No known title fits: ask which one is meant.';

async function dispatch(
  service: NetflixServiceLike,
  name: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<unknown> {
  if (name === 'netflix_search') {
    const query = typeof args.query === 'string' ? args.query.replace(/\s+/g, ' ').trim() : '';
    if (!query || query.length > NETFLIX_QUERY_MAX_CHARS) {
      throw new Error(`Give the words to search Netflix for, at most ${NETFLIX_QUERY_MAX_CHARS} characters.`);
    }
    const titles = await service.search(query, signal);
    return { query, titles, ...(titles.length ? {} : { titles_note: NOTHING_FOUND_NOTE }) };
  }
  if (name === 'netflix_series') return seriesAnswer(await service.series(titleRef(args).url, signal), args.season);
  if (name !== 'netflix_subtitles') throw new Error(`Unknown tool: ${name}`);
  const ref = titleRef(args);
  const language = typeof args.language === 'string' ? args.language.trim() : '';
  const title = await service.read(ref.url, language, signal);
  return {
    title: { name: title.title, duration_seconds: title.durationS, link: title.link },
    languages: title.languages,
    subtitles: title.subtitles,
    ...(title.subtitles ? {} : { subtitles_note: 'This title has no subtitles.' }),
  };
}

export function createNetflixMcpServer(service: NetflixServiceLike): ToolServer {
  return createToolServer({
    name: NETFLIX_SERVER_NAME,
    tools: NETFLIX_TOOLS,
    dispatch: (name, args, signal) => dispatch(service, name, args, signal),
  });
}
