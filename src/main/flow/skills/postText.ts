export const INVISIBLE = new RegExp('[\\u200b\\u200e\\u200f\\u202a-\\u202e\\ufeff]', 'g');

export function tidyPostText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/ /g, ' ')
    .replace(INVISIBLE, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/^[ \t]+|[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
