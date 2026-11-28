import { normalizeIntentText } from './intentText';
import { strictYoutubeVideoId } from './youtubeUrl';

export interface DirectLyricsInput {
  title: string;
  artist?: string;
  unsplitTitle?: string;
  youtubeUrl?: string;
  captionsOnly?: boolean;
}

function unquote(title: string): string {
  const wrapped = /^(?:《(.+)》|〈(.+)〉|「(.+)」|『(.+)』|"(.+)")$/u.exec(title.trim());
  return wrapped?.slice(1).find(Boolean) ?? title.trim();
}

/** A link on its own only names this connector when the caller explicitly selected it. */
function directVideoInput(goal: string, acceptBare: boolean): DirectLyricsInput | null {
  const words = goal.trim().split(/\s+/u);
  if (words.length > 2) return null;
  const url = words.find((word) => strictYoutubeVideoId(word));
  if (!url) return null;
  const other = words.find((word) => word !== url);
  if (!other) return acceptBare && words.length === 1 ? { title: '', youtubeUrl: url } : null;
  if (/^(?:lyrics|歌詞|歌词)$/iu.test(other)) return { title: '', youtubeUrl: url };
  return /^(?:captions|subtitles|字幕)$/iu.test(other) ? { title: '', youtubeUrl: url, captionsOnly: true } : null;
}

export function asksForYoutubeWords(goal: string): boolean {
  return directVideoInput(goal, false) !== null;
}

/** A request for the words themselves. Questions about, translations of, and edits to lyrics belong to the agent. */
export function naturalLyricsInput(goal: string): DirectLyricsInput | null {
  if (/https?:\/\//i.test(goal)) return directVideoInput(goal, false);
  const text = normalizeIntentText(goal);
  if (!text || text.length > 180 || /[\n\x60?？]|^(?:>|不要|別|别|do not|don['’]t)/iu.test(text)) return null;
  const request = text.replace(/^(?:請|请)?(?:(?:幫我|帮我|給我|给我|我要|我想看|我想要)(?:找一下|找找|搜尋|搜索|查詢|查询|找|查)?|找一下|找找|搜尋|搜索|查詢|查询|查一下)?\s*/u, '').trim();
  const match = /^(.+?)\s*(?:的\s*)?(?:歌詞|歌词)[。！!]?$/u.exec(request)
    ?? /^(.+?)\s+lyrics[.!]?$/iu.exec(request)
    ?? /^(?:lyrics\s+(?:for|to|of)\s+|(?:歌詞|歌词)\s*[:：]\s*)(.+)$/iu.exec(request);
  const name = match?.[1]?.trim();
  if (!name || /解[釋释]|翻[譯译]|分析|意思|摘要|改[寫写]|[創创][作寫写]|不要|[幫帮]我|寫一|写一|\b(?:(?:re)?write|translate|explain|analy[sz]e|summari[sz]e|meaning)\b/iu.test(name)) return null;
  const song = /^(.+?)\s+[-–—]\s+(.+)$/u.exec(name)
    ?? /^(.+?)\s*(?:的\s*)?[《〈「『](.+)[》〉」』]$/u.exec(name);
  if (!/^[《〈「『"]/u.test(name)) {
    if (song) return { artist: unquote(song[1]), title: unquote(song[2]) };
    const possessive = /^(.{2,}?)\s*的\s*(.+)$/u.exec(name);
    if (possessive) return { artist: possessive[1], title: possessive[2], unsplitTitle: name };
  }
  return { title: unquote(name) };
}

/** Deterministic inputs to the selected lyrics connector. Free-form requests keep agent routing. */
export function lyricsCommandInput(goal: string): DirectLyricsInput | null {
  const natural = naturalLyricsInput(goal);
  if (natural) return natural;
  if (/https?:\/\//i.test(goal)) return directVideoInput(goal, true);
  const song = /^([^\n]+?)\s+[-–—]\s+([^\n]+)$/.exec(goal.trim());
  return song ? { artist: song[1].trim(), title: song[2].trim() } : null;
}
