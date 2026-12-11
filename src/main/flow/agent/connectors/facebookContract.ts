export const FACEBOOK_NOTES = [
  'FACEBOOK NOTES:',
  '- Cite every post you mention with its link, as a Markdown link.',
  '- facebook_post returns at most 40 comments: a sample of a busy post. To analyze all or most comments, call facebook_comments and say how many of comment_count (replies included) you read; its replies come under each comment in reply_list.',
  '- facebook_search and facebook_feed return each post\'s opening text and counts; read a post whole with facebook_post only when its full text or comments matter.',
  '- Counts are what Facebook showed at the time read; reactions_by_kind lists only the kinds Facebook shows for the post.',
  '- A profile\'s followers, friends and members are Facebook\'s own words, rounded as Facebook shows them: quote them, do not turn them into exact numbers.',
  '- You see the post text and comments as text, not the photos or videos themselves; never describe what a picture shows.',
].join('\n');
