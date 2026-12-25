import { areaParts, fold, type Location } from './places';

type Match = 'covered' | 'possible' | undefined;

export function isBoundary(area: string): boolean {
  return /以[東东西南北內内]|所[圍围]|附近|[鄰邻]近|等地|沿[線线]|全[區区]|部分|周[邊边]|一[帶带]|範圍/u.test(area);
}

function address(text: string) {
  const clean = fold(text).replace(/(\d+)號之(\d+)/gu, '$1之$2號');
  const road = clean.match(/[^/：:。;；区乡镇县村里鄰及~至到]+?(?:大道|路|街)/u)?.[0];
  return {
    road, section: clean.match(/\d+段/u)?.[0], lane: clean.match(/\d+巷/u)?.[0],
    alley: clean.match(/\d+弄/u)?.[0], village: clean.match(/[^/区乡镇市县]+[里村]/u)?.[0],
    number: clean.match(/(\d+)(?:之(\d+))?號/u),
  };
}

function houseMatch(query: ReturnType<typeof address>, part: string): Match {
  const rule = address(part);
  if (rule.road && query.road && query.road !== rule.road) return undefined;
  if (rule.village && query.village && rule.village !== query.village) return undefined;
  for (const key of ['section', 'lane', 'alley'] as const) {
    if (rule[key] && query[key] && rule[key] !== query[key]) return undefined;
    if (rule[key] && !query[key]) return query.number && key !== 'section' ? undefined : 'possible';
  }
  if (!rule.road && !rule.village) return 'possible';
  if ((rule.road && !query.road) || (rule.village && !query.village)) return 'possible';
  if (/(?:部分|附近|周[邊边]|一帶|以[东西南北]|範围|排除|不含)/u.test(part)) return 'possible';
  const odd = /[單单奇](?:數|数|號|号)/u.test(part);
  const even = /[雙双偶](?:數|数|號|号)/u.test(part);
  if (!query.number) return 'possible';
  const n = Number(query.number[1]);
  if (odd !== even && (n % 2 === 1) !== odd) return undefined;
  if (/\d+之\d+號?[~至到–-]|[~至到–-]\d+之\d+號/u.test(part)) return 'possible';
  const range = /(\d+)號?\s*(?:~|至|到|–|-)\s*(\d+)號/u.exec(part);
  if (range) {
    if (Number(range[1]) > Number(range[2])) return 'possible';
    if (n < Number(range[1]) || n > Number(range[2])) return undefined;
    if ((query.lane && !rule.lane) || (query.alley && !rule.alley) || query.number[2]) return 'possible';
    return 'covered';
  }
  if (rule.number) {
    if (/號以[上下內外]/u.test(part)) return 'possible';
    if (n !== Number(rule.number[1]) || rule.number[2] !== query.number[2]) return undefined;
    if (query.lane !== rule.lane || query.alley !== rule.alley) return undefined;
    return 'covered';
  }
  if (query.lane !== rule.lane || query.alley !== rule.alley) return 'possible';
  return /全(?:线|段|部|里|区)|全數/u.test(part) || odd !== even ? 'covered' : 'possible';
}

export function matchArea(place: Location, area: string, city = '', district = ''): Match {
  const { scope, street, cityOnly } = areaParts(area.replace(/[、，,\n]/gu, ';'));
  if (place.city && !scope.includes(fold(place.city)) && !fold(city).includes(fold(place.city))) return undefined;
  if (place.district && !scope.includes(fold(place.district)) && !fold(district).includes(fold(place.district)) &&
      !(cityOnly && !district && !scope.includes('区'))) return undefined;
  if (!place.rest || !area) return 'possible';
  if (isBoundary(area) || /[\uE000-\uF8FF]/u.test(area) ||
      /號[~至到][^;。]*[路街里村]|[路街][^;。]*[~至到][^;。]*[路街]/u.test(scope)) return 'possible';
  const query = address(place.rest.replace(/(\d+)-(\d+)號/u, '$1之$2號'));
  if (/[路街][與与].*[路街]口/u.test(street) && street.includes(place.rest)) return 'possible';
  if (query.road && !scope.includes(query.road)) {
    if (/^[街路]|[村里](?:[。;]|$)|[路街][村里]|[^\d]段(?:$|[^;。]*小段)/u.test(street)) return 'possible';
    return /[路街]/u.test(street) ? undefined : 'possible';
  }
  if (!query.road && !query.village) return scope.includes(place.rest) ? 'possible' : undefined;
  let possible = false;
  let prefix = '';
  const multipleDistricts = /[,、，]/u.test(district) || (scope.match(/区/gu)?.length ?? 0) > 1;
  for (const raw of street.split(/[。;]|[及與与](?=[^;。]*[路街])/u)) {
    let part = fold(raw);
    if (/^(?:[單单双偶奇]|\d)/u.test(part)) part = `${prefix}${part}`;
    prefix = part.match(/^.*(?:路|街|大道)(?:\d+段)?(?:\d+巷)?(?:\d+弄)?/u)?.[0] ?? '';
    if (query.road && !part.includes(query.road)) continue;
    if (/\d+及\d+巷/u.test(part)) return 'possible';
    const match = houseMatch(query, part);
    if (match === 'covered') {
      if (!place.city || cityOnly || (multipleDistricts && (!place.district || !part.includes(fold(place.district))))) return 'possible';
      return match;
    }
    if (match) possible = true;
  }
  return possible ? 'possible' : undefined;
}
