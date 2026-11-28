import { getLangCache, t } from '../i18n';
import { strictYoutubeVideoId, youtubeWatchUrl } from '../../shared/youtubeUrl';
import { LRCLIB_ORIGIN, type LyricsFind, type LyricsQuery, type LyricsService } from './lyricsService';

export interface LyricsDocument {
  title: string;
  artist: string;
  text: string;
  source: 'LRCLIB' | 'YouTube Music' | 'Genius' | 'YouTube';
  url: string;
  language?: string;
  auto?: boolean;
}

export interface LyricsSources {
  catalog: LyricsService;
  recording?: (query: LyricsQuery, signal: AbortSignal) => Promise<{ title: string; artist: string; videoId: string } | null>;
  video: (id: string, signal: AbortSignal) => Promise<{ title: string; channel: string }>;
  captions: (id: string, signal: AbortSignal) => Promise<{ text: string; language: string; auto: boolean } | null>;
  music: (query: LyricsQuery, id: string | null, signal: AbortSignal) => Promise<LyricsDocument | null>;
  genius: (query: LyricsQuery, signal: AbortSignal) => Promise<LyricsDocument | null>;
}

export interface LyricsRequest extends LyricsQuery {
  unsplitTitle?: string;
  youtubeUrl?: string;
  captionsOnly?: boolean;
}

export interface LyricsAnswer {
  query: LyricsQuery;
  found?: LyricsFind;
  document?: LyricsDocument;
  instrumental?: boolean;
  unavailable?: boolean;
}

const VIDEO_LABEL = /\s*[([]\s*(?:official\s+)?(?:music\s+video|video|audio|lyric(?:s|\s+video)?|mv|hd|4k)\s*[)\]]\s*$/i;
const VERSION = /\b(?:live|cover|remix|medley|karaoke|acoustic)\b|現場|现场|翻唱|串燒|串烧/i;

/** Official uploads often put both scripts in each credit, e.g. the artist and title on a Jay Chou MV. */
function creditNames(raw: string): string[] {
  const name = raw.trim();
  const parallel = /^([\p{Script=Han}]+)\s+([a-z][a-z .'-]+)$/iu.exec(name)
    ?? /^(.+?)\s*[（(]([^()（）]+)[)）]$/u.exec(name);
  if (!parallel || VERSION.test(parallel[2])) return [name];
  return [parallel[1].trim(), parallel[2].trim(), name];
}

export function songFromVideo(title: string, channel: string): LyricsQuery {
  const clean = title.replace(/^\[(?:official\s+)?(?:mv|music video)\]\s*/i, '').replace(VIDEO_LABEL, '')
    .replace(/\s*[-–—]?\s*official\s+(?:music\s+video|mv|audio|video)\s*$/i, '').trim();
  const uploader = channel.replace(/\s*-\s*Topic$|VEVO$/i, '').trim();
  const enclosed = /^(.+?)\s*[《〈【]([^》〉】]+)[》〉】]/u.exec(clean)
    ?? /^(.+?)\s+['‘“](.+)['’”]$/u.exec(clean);
  const split = /^(.+?)\s+[-–—_]\s+(.+)$/.exec(clean);
  const parts = enclosed ?? split;
  const reversed = !enclosed && parts?.[2].toLowerCase() === uploader.toLowerCase();
  const [song, ...titleAliases] = creditNames(parts ? parts[reversed ? 1 : 2] : clean);
  const [artist, ...artistAliases] = creditNames(parts ? parts[reversed ? 2 : 1] : uploader);
  return {
    title: song, artist,
    ...(titleAliases.length ? { titleAliases } : {}),
    ...(artistAliases.length ? { artistAliases } : {}),
  };
}

/** An unavailable source can fall through. Stopping the call never starts the next source. */
async function attempt<T>(read: () => Promise<T>, signal: AbortSignal): Promise<T | undefined> {
  signal.throwIfAborted();
  try {
    const value = await read();
    signal.throwIfAborted();
    return value;
  } catch {
    signal.throwIfAborted();
    return undefined;
  }
}

export async function resolveLyrics(input: LyricsRequest, sources: LyricsSources, signal: AbortSignal): Promise<LyricsAnswer> {
  const id = input.youtubeUrl ? strictYoutubeVideoId(input.youtubeUrl) : null;
  if (input.youtubeUrl && !id) throw new Error('Expected a YouTube or YouTube Music video URL');
  if (input.captionsOnly && !id) throw new Error('Video subtitles require youtube_url');
  const video = id ? await attempt(() => sources.video(id, signal), signal) : undefined;
  const identify = sources.recording;
  const recording = !id && !input.artist && identify
    ? await attempt(() => identify(input, signal), signal) : null;
  const query = video ? songFromVideo(video.title, video.channel)
    : recording ? { ...input, title: recording.title, artist: recording.artist } : input;
  const version = Boolean(video && VERSION.test(video.title));
  const answer: LyricsAnswer = { query };

  async function captionDocument(): Promise<LyricsDocument | undefined> {
    if (!id) return undefined;
    const track = await attempt(() => sources.captions(id, signal), signal);
    if (!track?.text.trim()) return undefined;
    return { title: video?.title || query.title || id, artist: video?.channel || '', source: 'YouTube', url: youtubeWatchUrl(id), ...track };
  }
  if (input.captionsOnly) return { query, document: await captionDocument() };

  // A cover, concert or medley can have different words from the album recording.
  if (query.title) {
    answer.found = await attempt(() => sources.catalog.find(query, signal), signal);
    if (!query.artist && !id) return { ...answer, unavailable: !answer.found };
    const song = answer.found?.matches[0];
    // The catalogue folds edition suffixes for discovery. To deliver a specific performance,
    // the selected raw record must still have that edition and the requested artist.
    const exactEdition = song && song.record.title.normalize('NFKC').toLowerCase() === query.title.normalize('NFKC').toLowerCase()
      && song.record.artist.normalize('NFKC').toLowerCase() === query.artist?.normalize('NFKC').toLowerCase()
      && VERSION.test(song.record.title);
    if (song && query.artist && (!version || exactEdition)) {
      if (song.instrumental && !id) return { ...answer, instrumental: true };
      const row = song.record;
      const words = row.plainLyrics || row.syncedLyrics;
      if (!row.instrumental && words) return { ...answer, document: {
        title: row.title, artist: row.artist, text: words, source: 'LRCLIB', url: `${LRCLIB_ORIGIN}/api/get/${row.id}`,
      } };
    }
  }
  // In unquoted requests the Chinese possessive particle may be part of the song title instead of separating artist and song.
  const unsplitTitle = input.unsplitTitle;
  if (unsplitTitle && identify && !answer.found?.matches.length) {
    const whole = await attempt(() => identify({ title: unsplitTitle }, signal), signal);
    if (whole) return resolveLyrics({ title: whole.title, artist: whole.artist }, sources, signal);
  }
  const music = await attempt(() => sources.music(query, id ?? recording?.videoId ?? null, signal), signal);
  if (music) return { ...answer, document: music };
  if (id) {
    const captions = await captionDocument();
    if (captions) return { ...answer, document: captions };
  }
  if (!version && query.title && query.artist) {
    const genius = await attempt(() => sources.genius(query, signal), signal);
    if (genius) return { ...answer, document: genius };
  }
  return answer;
}

/** Only metadata is needed to ask which recording the listener meant. */
export function lyricsLookupMessage(answer: LyricsAnswer): string {
  const artists = !answer.query.artist ? answer.found?.matches.map((song) => song.artist) : undefined;
  if (artists?.length) return t(getLangCache(), 'lyrics.whichArtist', { title: answer.query.title, artists: [...new Set(artists)].join(' / ') });
  return t(getLangCache(), answer.instrumental ? 'lyrics.instrumental' : 'lyrics.unavailable');
}

/** Literal display text for the chat and bots. The model only receives recording metadata. */
export function lyricsReply(doc: LyricsDocument): string {
  const title = [doc.artist, doc.title].filter(Boolean).join(' — ').replace(/[\r\n]+/g, ' ');
  const caption = doc.source === 'YouTube'
    ? t(getLangCache(), doc.auto ? 'lyrics.autoCaptions' : 'lyrics.captions', { language: doc.language ?? '' }) : '';
  return [[title, caption].filter(Boolean).join('\n'), doc.text.trim().replace(/\r\n?/g, '\n')].join('\n\n');
}
