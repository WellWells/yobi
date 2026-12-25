import { holdsTerm, searchForm, searchTerms } from './kbTokens';

export interface ReadConversation<T> {
  item: T;
  title: string;
  turns: readonly string[];
  text: string;
}

export interface StoredConversation<T> {
  raw: string;
  read: () => ReadConversation<T>;
}

export interface FoundConversation<T> {
  item: T;
  turn: number;
  piece?: string;
}

type NewestFirst<T> = (a: T, b: T) => number;

const HALF = 0.4999;

const MAX_WORDS = 40;

const MAX_PIECE = 80;

export function searchWords(query: string): string[] {
  return searchTerms([query])[0].slice(0, MAX_WORDS);
}

export function searchConversations<T>(query: string, all: readonly StoredConversation<T>[], newestFirst: NewestFirst<T>): FoundConversation<T>[] {
  const phrase = query.trim().toLowerCase();
  const holdsPhrase = (text: string): boolean => text.toLowerCase().includes(phrase);
  const found = all.flatMap(({ raw, read }) => {
    if (!holdsPhrase(raw)) return [];
    const { item, turns, text } = read();
    return holdsPhrase(text) ? [{ item, turn: Math.max(0, turns.findIndex(holdsPhrase)) }] : [];
  });
  if (found.length > 0) return found.sort((a, b) => newestFirst(a.item, b.item));
  return byWords(query, all, newestFirst, HALF);
}

export function nearestConversations<T>(query: string, all: readonly StoredConversation<T>[], newestFirst: NewestFirst<T>): FoundConversation<T>[] {
  return byWords(query, all, newestFirst, 0);
}

function byWords<T>(query: string, all: readonly StoredConversation<T>[], newestFirst: NewestFirst<T>, share: number): FoundConversation<T>[] {
  const words = searchWords(query);
  const stored = all.map(({ raw }) => wordsIn(raw, words));
  const weights = new Map(words.map((word) => {
    const holders = stored.filter((held) => held.includes(word)).length;
    return [word, Math.log(1 + all.length / Math.max(1, holders))];
  }));
  const weigh = (held: readonly string[]): number => held.reduce((sum, word) => sum + (weights.get(word) ?? 0), 0);
  const least = weigh(words) * share;
  const isEnough = (weight: number): boolean => weight > 0 && weight >= least;

  return all
    .flatMap(({ read }, index) => {
      if (!isEnough(weigh(stored[index]))) return [];
      const { item, title, turns } = read();
      const named = wordsIn(title, words);
      const [best] = turns
        .map((turn, at) => {
          const said = wordsIn(turn, words);
          const held = words.filter((word) => named.includes(word) || said.includes(word));
          return { at, held, said: weigh(said), weight: weigh(held) };
        })
        .sort((a, b) => b.weight - a.weight || b.said - a.said);
      if (!best || !isEnough(best.weight)) return [];
      const rarest = best.held.reduce((a, b) => (weigh([b]) > weigh([a]) ? b : a));
      return [{ item, turn: best.at, weight: best.weight, piece: pieceAround(rarest, query, `${title}\n${turns[best.at]}`) }];
    })
    .sort((a, b) => b.weight - a.weight || newestFirst(a.item, b.item))
    .map(({ item, turn, piece }) => ({ item, turn, piece }));
}

function wordsIn(text: string, words: readonly string[]): string[] {
  const form = searchForm(text);
  return words.filter((word) => holdsTerm(form, word));
}

function pieceAround(word: string, query: string, text: string): string {
  const asked = searchForm(query);
  const form = searchForm(text);
  let start = asked.indexOf(word);
  let end = start + word.length;
  while (end < asked.length && end - start < MAX_PIECE && form.includes(asked.slice(start, end + 1))) end += 1;
  while (start > 0 && end - start < MAX_PIECE && form.includes(asked.slice(start - 1, end))) start -= 1;
  const piece = asked.slice(start, end).trim();
  const at = form.indexOf(piece);
  return text.slice(at, at + piece.length);
}
