import { escapeRegExp } from '../../shared/regex';
import { KLRT_STATIONS, KRTC_STATIONS } from './krtcStations';
import { buildMetroIndex, CITY_PREFIXES, type MetroAlias, type MetroIndex } from './metroResolve';
import type { MetroStation } from './metroTypes';
import { ANKENG_STATIONS, DANHAI_STATIONS, SANYING_STATIONS } from './ntmetroStations';
import { TMRT_STATIONS } from './tmrtStations';
import { TRTC_STATIONS } from './trtcStations';
import { TYMC_STATIONS } from './tymcStations';

export const METRO_STATIONS: readonly MetroStation[] = [
  ...TRTC_STATIONS, ...TYMC_STATIONS, ...DANHAI_STATIONS, ...ANKENG_STATIONS, ...SANYING_STATIONS,
  ...TMRT_STATIONS, ...KRTC_STATIONS, ...KLRT_STATIONS,
];

export const METRO_ALIASES: readonly MetroAlias[] = [
  { words: ['桃園機場', '桃園國際機場', '桃機', 'Taoyuan Airport'], stations: [{ network: 'tymc', zh: '機場第一航廈' }, { network: 'tymc', zh: '機場第二航廈' }] },
  { words: ['第一航廈', '一航', 'T1', '航廈一'], stations: [{ network: 'tymc', zh: '機場第一航廈' }] },
  { words: ['第二航廈', '二航', 'T2', '航廈二'], stations: [{ network: 'tymc', zh: '機場第二航廈' }] },
  { words: ['桃園高鐵', '高鐵桃園站'], stations: [{ network: 'tymc', zh: '高鐵桃園' }] },
  { words: ['北車'], stations: [{ network: 'trtc', zh: '台北車站' }, { network: 'tymc', zh: '台北車站' }] },
  { words: ['101', '台北101', '世貿中心'], stations: [{ network: 'trtc', zh: '台北101/世貿' }] },
  { words: ['北投子'], stations: [{ network: 'danhai', zh: '淡金北新' }] },
  { words: ['士林夜市'], stations: [{ network: 'trtc', zh: '劍潭' }] },
  { words: ['鶯歌老街', '陶瓷老街'], stations: [{ network: 'sanying', zh: '陶瓷老街' }] },
  { words: ['小巨蛋'], stations: [{ network: 'trtc', zh: '台北小巨蛋' }] },
  { words: ['台中高鐵', '高鐵台中'], stations: [{ network: 'tmrt', zh: '高鐵臺中站' }] },
  { words: ['小港機場', '高雄機場', '高雄小港機場'], stations: [{ network: 'krtc', zh: '高雄國際機場' }] },
  { words: ['左營高鐵', '高鐵左營', '新左營'], stations: [{ network: 'krtc', zh: '左營' }] },
];

let named: { index: MetroIndex; byNode: ReadonlyMap<string, MetroStation> } | undefined;

function names(): NonNullable<typeof named> {
  named ??= {
    index: buildMetroIndex(METRO_STATIONS, METRO_ALIASES),
    byNode: new Map(METRO_STATIONS.flatMap((station) => station.codes.map((code) => [`${station.network}:${code}`, station] as const))),
  };
  return named;
}

const BETWEEN = String.raw`[\s·・\-_'"]*`;
const CITIES: ReadonlySet<string> = new Set(CITY_PREFIXES);

export function namesMetroStation(node: string, text: string): boolean {
  const { index, byNode } = names();
  const station = byNode.get(node);
  if (!station) return false;
  const words = text.normalize('NFKC').toLowerCase().replaceAll('臺', '台');
  const numbered = station.codes.filter((code) => /^\d/u.test(code)).map((code) => code.toLowerCase());
  return (index.keysOf.get(station) ?? []).some((key) => {
    if (CITIES.has(key) || numbered.includes(key)) return false;
    const written = key.length > 3 ? [...key].map(escapeRegExp).join(BETWEEN) : escapeRegExp(key);
    return new RegExp(`${/^[a-z0-9]/u.test(key) ? '(?<![a-z0-9])' : ''}${written}${/[a-z0-9]$/u.test(key) ? '(?![a-z0-9])' : ''}`, 'u').test(words);
  });
}
