export const NETFLIX_NOTES = [
  'NETFLIX NOTES:',
  '- What a title says comes only from its subtitles; with subtitles null, say its words could not be read and never guess them from the title.',
  '- The subtitles are one language of several: to compare or translate between languages, read the title once per language tag from `languages`.',
  '- Cite the title you read with its link, as a Markdown link.',
  '- A title named without a link: find it with netflix_search first, then read the link it gives.',
  '- Which episode a series is up to, or what its episodes are: netflix_series. It is what Netflix streams for this account now; it has no air dates, so never state one from it.',
  '- "Tell me when there is a new episode" is a flow. Put this in its goal, with the link filled in: an mcp step (server "Netflix", tool "netflix_series", arguments {"url": "<link>"}), a js step returning JSON.parse of its output .latest?.link ?? "", on_change on that value, stop, then the message. Compare latest.link only: titles get reworded.',
].join('\n');
