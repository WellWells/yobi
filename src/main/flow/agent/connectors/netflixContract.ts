/**
 * What the Netflix connector's tool description cannot say on its own. Its tool needs no contract
 * table: it is read-only and says so in its annotations.
 */
export const NETFLIX_NOTES = [
  'NETFLIX NOTES:',
  '- What a title says comes only from its subtitles; with subtitles null, say its words could not be read and never guess them from the title.',
  '- The subtitles are one language of several: to compare or translate between languages, read the title once per language tag from `languages`.',
  '- Cite the title you read with its link, as a Markdown link.',
  '- A title named without a link: find it with netflix_search first, then read the link it gives.',
].join('\n');
