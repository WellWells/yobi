import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { createToolServer, ToolResultWithDisplayText, type ToolServer } from '../mcp/inProcessServer';
import { lyricsCommandInput } from '../../shared/lyricsInput';
import { getLangCache, t } from '../i18n';
import { lyricsReply, lyricsLookupMessage, type LyricsAnswer, type LyricsRequest } from './lyricsOutput';
import type { LyricsSong } from './lyricsService';
import { lyricsLinks } from './lyricsLinks';

export { lyricsLinks };

export const LYRICS_SERVER_NAME = 'Lyrics';

const ALIASES_MAX = 6;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

export const LYRICS_TOOLS: Tool[] = [
  {
    name: 'lyrics_find',
    description:
      'Find full lyrics by title and artist (fix typos, pass alternate names), or by youtube_url. Displays the full text in the chat; returns metadata only. For subtitles of the exact video set captions_only. If ambiguous, ask which artist.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'A lookup as written by the user, e.g. 百花繚乱 歌詞. Use title and artist instead when known.' },
        youtube_url: { type: 'string', description: 'YouTube or YouTube Music video URL instead of a title' },
        captions_only: { type: 'boolean', description: 'Read the linked video’s own subtitle track only' },
        title: { type: 'string', description: 'Song title, official spelling in its original script' },
        artist: { type: 'string', description: 'Artist or band; leave out when the user did not say and you are not sure' },
        title_aliases: { type: 'array', items: { type: 'string' }, description: 'Other names of the song: translated, romanized, original script' },
        artist_aliases: { type: 'array', items: { type: 'string' }, description: 'Other names of the artist' },
      },
      anyOf: [{ required: ['title'] }, { required: ['youtube_url'] }, { required: ['query'] }],
    },
    annotations: { title: 'Find a song’s lyrics', ...READ_ONLY },
  },
];

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Missing required argument: ${field}`);
  return value.trim();
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** A list of names, or one name the model wrote as a plain string. */
function names(value: unknown): string[] {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,，、/]/) : [];
  return list.filter((item): item is string => typeof item === 'string' && item.trim() !== '').map((item) => item.trim()).slice(0, ALIASES_MAX);
}

function length(seconds: number): string | undefined {
  if (seconds <= 0) return undefined;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function songView(song: LyricsSong): Record<string, unknown> {
  const duration = length(song.duration);
  return {
    title: song.title,
    artist: song.artist,
    ...(song.album ? { album: song.album } : {}),
    ...(duration ? { length: duration } : {}),
    timed_lyrics: song.synced,
    ...(song.instrumental ? { instrumental: true } : {}),
    versions: song.versions,
    links: lyricsLinks(song),
  };
}

const NOTE_ONE = 'Confirmed. The words are shown directly in the chat. Give only the song and artist.';
/** LRCLIB does not rank by popularity: a bare "Hello" answers tribute acts, never Adele. */
const NOTE_TITLE_ONLY = 'Found by the title alone, and LRCLIB does not rank by popularity, so the famous one may be missing: unless the user already named the artist, list what was found and ask them which artist they mean.';
/** Told only "Confirmed", a model can say the singer could not be confirmed. */
const NOTE_RESPELLED = 'Confirmed: the artist name was misspelled. Give its corrected spelling briefly.';
/** A misspelled request ("heven" by "jeni") passed as written can match another band's "Heven". */
const RETRY_SPELLING = 'If the title or artist may be misspelled or not the official name (heven → Heaven, jeni → JENNIE), call lyrics_find again with the official spelling before answering.';
const NOTE_OTHER = `No song with this title by that artist. ${RETRY_SPELLING} Otherwise the same title by other artists is listed: if one is plainly the artist the user meant under another name, give that song and say so; else ask the user which one they meant.`;
const NOTE_NONE = `No song matched. ${RETRY_SPELLING} Otherwise ask the user, offering the near titles if one fits.`;

type FindLyrics = (input: LyricsRequest, signal: AbortSignal) => Promise<LyricsAnswer>;

async function dispatch(find: FindLyrics, name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
  if (name !== 'lyrics_find') throw new Error(`Unknown tool: ${name}`);
  const raw = optionalString(args.query);
  const command = !optionalString(args.title) && !optionalString(args.youtube_url) && raw ? lyricsCommandInput(raw) : null;
  if (!command && 'query' in args && !optionalString(args.title) && !optionalString(args.youtube_url)) {
    return { message: t(getLangCache(), 'lyrics.needTitle'), note: 'Extract the song title and artist from the request and retry with those fields. Ask for the title only if missing.' };
  }
  // Models also write one `aliases` list for both: it is matched as either.
  const either = names(args.aliases);
  const url = optionalString(args.youtube_url) ?? (/^https?:\/\//i.test(optionalString(args.title) ?? '') ? optionalString(args.title) : undefined);
  const input: LyricsRequest = command ?? {
    title: url ? '' : requireString(args.title, 'title or youtube_url'),
    youtubeUrl: url, captionsOnly: args.captions_only === true,
    artist: optionalString(args.artist),
    titleAliases: [...names(args.title_aliases), ...either].slice(0, ALIASES_MAX),
    artistAliases: [...names(args.artist_aliases), ...either].slice(0, ALIASES_MAX),
  };
  const { query, found, document, instrumental, unavailable } = await find(input, signal);
  if (document) {
    const body = {
      matches: found?.matches.map(songView) ?? [],
      title: document.title, artist: document.artist, source: document.source, url: document.url,
      ...(document.language ? { language: document.language, automatic: document.auto } : {}),
      note: found?.respelled ? NOTE_RESPELLED : NOTE_ONE,
    };
    return new ToolResultWithDisplayText(body, lyricsReply(document));
  }
  if (command) {
    const message = lyricsLookupMessage({ query, found, instrumental });
    return { message, matches: found?.matches.map(songView) ?? [], note: found?.matches.length && !query.artist ? NOTE_TITLE_ONLY : NOTE_NONE };
  }
  if (instrumental) return { matches: found?.matches.map(songView), instrumental: true, note: 'This recording is instrumental.' };
  if (!found) return { matches: [], note: unavailable ? 'The lyrics catalogue could not be reached.' : 'No lyrics or subtitles could be retrieved for this request.' };
  if (found.matches.length > 0) {
    // With the artist given, more than one is that artist's names or versions (a Latin and a native spelling), not a
    // choice; without it, even one is only a guess.
    const note = !query.artist ? NOTE_TITLE_ONLY : 'Song found, but no lyrics could be retrieved. Give the source link.';
    return { matches: found.matches.map(songView), note };
  }
  if (found.otherArtists.length > 0) {
    return { matches: [], other_artists: found.otherArtists.map(songView), note: NOTE_OTHER };
  }
  return { matches: [], ...(found.near.length > 0 ? { near: found.near } : {}), note: NOTE_NONE };
}

export function createLyricsMcpServer(find: FindLyrics): ToolServer {
  return createToolServer({
    name: LYRICS_SERVER_NAME,
    tools: LYRICS_TOOLS,
    dispatch: (toolName, args, signal) => dispatch(find, toolName, args, signal),
  });
}
