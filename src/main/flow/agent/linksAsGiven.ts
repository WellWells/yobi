import { editDistance } from '../../../shared/nearestName';

const ESCAPES = /(?:%[0-9a-f]{2})+/gi;
const ADDRESS = /https?:\/\/[^\s<>"()\]|\\，。、；：！？「」『』（）【】《》]*[^\s<>"()\]|\\，。、；：！？「」『』（）【】《》.,;:!?'*_]/gi;
const SLIP_MAX = 3;

function outsideEscapes(address: string): string {
  return address.replace(ESCAPES, '%');
}

function spelled(address: string): string[] {
  try {
    return [...decodeURIComponent(address)];
  } catch {
    return [];
  }
}

function spellsAnotherWord(written: string, given: string, texts: readonly string[]): boolean {
  const before = spelled(given);
  return spelled(written).some((char, i, chars) => {
    if (char === before[i]) return false;
    const word = chars.slice(Math.max(0, i - 1), i + 2).join('').replace(/[^\p{L}\p{N}]/gu, '');
    return word !== '' && texts.some((text) => text.includes(word));
  });
}

function addressesIn(texts: readonly string[]): Set<string> {
  return new Set(texts.flatMap((text) => text.match(ADDRESS) ?? []));
}

function alike(written: string, addresses: ReadonlySet<string>): { address: string; distance: number }[] {
  const outside = outsideEscapes(written);
  return [...addresses]
    .filter((address) => outsideEscapes(address) === outside)
    .map((address) => ({ address, distance: editDistance(address, written) }))
    .sort((a, b) => a.distance - b.distance);
}

export function linksAsGiven(answer: string, seen: readonly string[], handed: readonly string[] = []): string {
  const given = addressesIn(seen);
  const toOpen = addressesIn(handed);
  return answer.replace(ADDRESS, (written) => {
    if (!written.includes('%') || given.has(written) || toOpen.has(written)) return written;
    const [made, next] = alike(written, toOpen);
    if (made && made.distance !== next?.distance) return made.address;
    const near = alike(written, given).filter(({ distance }) => distance <= SLIP_MAX);
    return near.length === 1 && !spellsAnotherWord(written, near[0].address, [answer, ...seen]) ? near[0].address : written;
  });
}
