export function joinSentences(first: string, second: string): string {
  if (!second) return first;
  return /[。！？」）]$/.test(first) ? `${first}${second}` : `${first} ${second}`;
}
