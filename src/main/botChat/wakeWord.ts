const WAKE_WORD = /^\s*[@＠]?[yｙ][oｏ][bｂ][iｉ](?![\p{Script=Latin}\p{Nd}_'’－-])(?!\s*的(?![士確确]))[\s,，:：、]*/iu;

export function addressedText(text: string): string | null {
  const match = WAKE_WORD.exec(text);
  return match ? text.slice(match[0].length).trim() : null;
}

export function linkRequestText(text: string): string {
  return addressedText(text) ?? text;
}
