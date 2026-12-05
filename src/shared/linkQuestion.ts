const LINK_IN_TEXT = /https?:\/\/[^\s<>"'，。、；！？）」』]+/gi;

const MAX_WORDS_AROUND_LINK = 500;

export function linksIn(text: string): string[] {
  return text.match(LINK_IN_TEXT) ?? [];
}

export function singleLinkOf(text: string): string | null {
  const trimmed = text.trim();
  const links = linksIn(trimmed);
  return links.length === 1 && links[0] === trimmed ? trimmed : null;
}

export function asksAboutLink(text: string): boolean {
  if (!text.match(LINK_IN_TEXT)) return false;
  const words = text.replace(LINK_IN_TEXT, ' ').trim();
  return words.length > 0 && words.length <= MAX_WORDS_AROUND_LINK;
}
