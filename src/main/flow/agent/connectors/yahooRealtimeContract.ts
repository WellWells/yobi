/**
 * What the Yahoo Realtime connector's tool descriptions cannot say on their own. Its tools need no
 * contract table: all are read-only and say so in their annotations. Paid for in the shared
 * connector catalog budget, so kept short.
 */
export const YAHOO_REALTIME_NOTES = [
  'YAHOO REALTIME NOTES:',
  '- It covers Japanese-language posts on X only (replies included). Present what it finds as what people in Japan are saying, never as all of X.',
  '- Posts are a sample (newest or most popular); cite each one you quote with its link, as a Markdown link.',
  "- Topic summaries are written by Yahoo, not by the posters: say so when you pass one on.",
].join('\n');
