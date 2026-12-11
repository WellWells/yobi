export const LYRICS_NOTES = [
  'LYRICS NOTES:',
  '- For an ordinary lyrics request call lyrics_find with title and artist if known, or just title to identify the recording. Pass youtube_url for a video link. Yobi displays the full text directly. Give only the song and artist; do not repeat lyrics or add source links.',
  '- Fix typos and misheard names before calling and pass translated or romanized names as aliases. When it returns several songs, or none, ask the user which one they mean and name the options.',
  '- Only lyrics_find shows the words. Never write, recall, translate or fetch them any other way (llm, shell, browser, page reading); when it shows none, say so and give its link.',
].join('\n');
