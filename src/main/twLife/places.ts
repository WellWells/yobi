import { normalizeTaiwanPlace, stemOf } from '../flow/skills/taiwanPlaces';
import { TAIWAN_TOWNS } from '../flow/skills/taiwanPlacesData';

export function fold(text: string): string {
  return normalizeTaiwanPlace(text.normalize('NFKC'))
    .replace(/([一二三四五六七八九十])段/gu, (_, digit: string) => `${'〇一二三四五六七八九十'.indexOf(digit)}段`);
}

export const cities = [...new Set(TAIWAN_TOWNS.map(([city]) => city))];
const towns = TAIWAN_TOWNS.map(([city, district]) => ({ city, district, full: fold(district), short: fold(stemOf(district)) }));
const prefixes = new Map(towns.map((t) => [fold(t.city) + t.full, t]));
const former = new Map<string, string>();
for (const t of towns) {
  if (!['新北市', '桃園市', '臺中市', '臺南市', '高雄市'].includes(t.city)) continue;
  const county = t.city === '新北市' ? '臺北縣' : `${stemOf(t.city)}縣`;
  for (const suffix of ['鄉', '鎮', '市']) {
    former.set(fold(`${county}${t.short}${suffix}`), fold(t.city) + t.full);
  }
}

export function areaParts(text: string) {
  const key = fold(text);
  for (const length of [7, 6, 5]) {
    const prefix = key.slice(0, length);
    const current = former.get(prefix) ?? prefix;
    if (prefixes.has(current)) return { scope: current + key.slice(length), street: key.slice(length) };
  }
  const cityOnly = /^(?:新竹市|嘉[義义]市)/u.test(key);
  return { scope: key, street: cityOnly ? key.slice(3) : key, cityOnly };
}

export interface Location {
  city?: string;
  district?: string;
  ambiguous?: string[];
  rest: string;
}

export function resolvePlace(place: string): Location {
  let rest = areaParts(place.replace(/^\d{3,6}(?=\p{Script=Han})/u, '')).scope;
  const full = cities.find((name) => rest.startsWith(fold(name)));
  const options = full ? [full] : cities.filter((name) => {
    const key = fold(stemOf(name));
    return rest === key || (rest.startsWith(key) && !/^[路街区镇乡里村]/u.test(rest.slice(key.length)));
  });
  if (options.length > 1) return { rest, ambiguous: options };
  const city = options[0];
  if (city) rest = rest.slice((full ?? stemOf(city)).length);
  const shortly = (name: string): boolean => {
    const key = fold(stemOf(name));
    return key !== fold(stemOf(city)) && (rest === key || towns.some((town) => town.city === name && rest.startsWith(key + town.full)));
  };
  const others = city ? cities.filter((name) => name !== city && (new RegExp(`${fold(name)}(?!場)`, 'u').test(rest) || shortly(name))) : [];
  if (city && others.length > 0) return { rest, ambiguous: [city, ...others] };
  const available = towns.filter((town) => !city || town.city === city);
  const exact = available.filter((town) => rest.startsWith(town.full));
  const hits = exact.length ? exact : available.filter((town) => rest === town.short);
  if (hits.length > 1) return { rest, ambiguous: hits.map((town) => town.city) };
  if (!hits.length) return { city, rest };
  const hit = hits[0];
  return { city: hit.city, district: hit.district, rest: rest.slice(exact.length ? hit.full.length : hit.short.length) };
}
