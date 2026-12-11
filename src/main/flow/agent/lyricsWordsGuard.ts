export const LYRICS_LLM_REFUSAL = 'ERROR: not run: song words come only from lyrics_find, which shows them in the chat itself; llm must not write, recall or translate them. Finish with the song and artist, or say the words could not be retrieved and give the link lyrics_find returned.';

export function lyricsBarLlm(tool: string, earlierTools: Iterable<string>): boolean {
  if (tool !== 'llm') return false;
  for (const earlier of earlierTools) {
    if (earlier.endsWith('lyrics_find')) return true;
  }
  return false;
}
