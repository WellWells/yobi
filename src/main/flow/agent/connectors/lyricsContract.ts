/**
 * What the Lyrics connector's tool description cannot say on its own. Its one tool needs no
 * contract table: it is read-only and says so in its annotations. Paid for in the shared connector
 * catalog budget, so kept short.
 */
export const LYRICS_NOTES = [
  'LYRICS NOTES:',
  '- For an ordinary lyrics request call lyrics_find with title and artist if known, or just title to identify the recording. Pass youtube_url for a video link. Yobi displays the full text directly. Give only the song and artist; do not repeat lyrics or add source links.',
  '- Fix typos and misheard names before calling and pass translated or romanized names as aliases. When it returns several songs, or none, ask the user which one they mean and name the options.',
].join('\n');
