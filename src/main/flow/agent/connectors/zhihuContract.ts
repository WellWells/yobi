/**
 * What the Zhihu connector's tool descriptions cannot say on their own. Its tools need no
 * contract table: they are read-only and say so in their annotations.
 */
export const ZHIHU_NOTES = [
  'ZHIHU NOTES:',
  '- What is new or trending on Zhihu: zhihu_hot. The "browser" and "search" tools are not signed in to Zhihu and get its sign-in page; that page says nothing about the user\'s own sign-in here.',
  '- Cite every question, answer, article or post you mention with its own link, as a Markdown link.',
  '- Comments and answers are the ones Zhihu lists first: a sample, never all of them. A note in the result says why some are missing.',
  '- A text ending in "…" is the part shown before a paywall or a cut; never complete it from memory.',
  '- You see the text, not the photos or videos themselves; never describe what a picture shows.',
].join('\n');
