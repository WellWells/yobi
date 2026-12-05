import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { NETFLIX_QUERY_MAX_CHARS } from '../../shared/linkSites/netflixLinks';
import { netflixVideoRef } from '../../shared/linkSites/rows';
import { createToolServer, type ToolServer } from '../mcp/inProcessServer';

export const NETFLIX_SERVER_NAME = 'netflix';

export interface NetflixTitleRead {
  title: string;
  durationS: number;
  link: string;
  languages: Array<{ tag: string; name: string }>;
  subtitles: { language: string; text: string } | null;
}

export interface NetflixServiceLike {
  read: (url: string, language: string, signal?: AbortSignal) => Promise<NetflixTitleRead>;
  search: (query: string, signal?: AbortSignal) => Promise<Array<{ title: string; link: string }>>;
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
      'Search Netflix for films and series by words (a title, a person, a genre), as the signed-in account sees its catalogue: the first titles Netflix lists, each with its name and its link for netflix_subtitles. Netflix lists related titles too, so check the names against what was asked. Needs the Netflix account signed in under Settings.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'What to search for, e.g. "JOJO" or "Squid Game"' },
      },
      required: ['query'],
    },
    annotations: { title: 'Search Netflix titles', ...READ_ONLY },
  },
];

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
    return { query, titles, ...(titles.length ? {} : { titles_note: 'Netflix lists no title for these words.' }) };
  }
  if (name !== 'netflix_subtitles') throw new Error(`Unknown tool: ${name}`);
  const raw = typeof args.url === 'string' ? args.url.trim() : '';
  const ref = netflixVideoRef(raw);
  if (!ref) {
    throw new Error(`Not a Netflix title URL: '${raw}'. Expected https://www.netflix.com/watch/<id> or https://www.netflix.com/title/<id>.`);
  }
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
