import type { MetroNetwork, MetroStation, TicketPrice } from './metroTypes';
import { ANKENG_STATIONS, DANHAI_STATIONS, SANYING_STATIONS } from './ntmetroStations';

export const NTMETRO_FARE_PAGES = {
  danhai: 'https://www.ntmetro.com.tw/basic/?node=10105',
  ankeng: 'https://www.ntmetro.com.tw/basic/?node=10106',
  sanying: 'https://www.ntmetro.com.tw/basic/?node=10166',
} as const;

export const NTMETRO_TICKETS_PAGE = 'https://www.ntmetro.com.tw/basic/?node=10102';

export const SANYING_FARE_IMAGE = {
  file: '/archive/file/5LiJ6bav57ea5qKv5b2i56Wo5YO56KGoKOm7keWtlynlrprnqL8uMDk5MDAxMzI3.jpg',
  lastModified: 'Tue, 09 Jun 2026 07:26:53 GMT',
} as const;

type NtmetroFareNetwork = 'danhai' | 'ankeng' | 'sanying';

const DANHAI_MATRIX: readonly (readonly number[])[] = [
  [0, 20, 20, 20, 20, 20, 20, 25, 25, 25, 25, 30, 25, 25],
  [20, 0, 20, 20, 20, 20, 20, 20, 25, 25, 25, 25, 25, 25],
  [20, 20, 0, 20, 20, 20, 20, 20, 20, 20, 25, 25, 25, 20],
  [20, 20, 20, 0, 20, 20, 20, 20, 20, 20, 20, 25, 20, 20],
  [20, 20, 20, 20, 0, 20, 20, 20, 20, 20, 20, 25, 20, 20],
  [20, 20, 20, 20, 20, 0, 20, 20, 20, 20, 20, 20, 20, 20],
  [20, 20, 20, 20, 20, 20, 0, 20, 20, 20, 20, 20, 20, 20],
  [25, 20, 20, 20, 20, 20, 20, 0, 20, 20, 20, 20, 20, 20],
  [25, 25, 20, 20, 20, 20, 20, 20, 0, 20, 20, 20, 20, 20],
  [25, 25, 20, 20, 20, 20, 20, 20, 20, 0, 20, 20, 20, 20],
  [25, 25, 25, 20, 20, 20, 20, 20, 20, 20, 0, 20, 20, 20],
  [25, 25, 25, 25, 25, 20, 20, 20, 20, 20, 20, 0, 20, 20],
  [25, 25, 25, 20, 20, 20, 20, 20, 20, 20, 20, 20, 0, 20],
  [25, 25, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 0],
];

const ANKENG_MATRIX: readonly (readonly number[])[] = [
  [0, 20, 20, 20, 20, 20, 20, 25, 25],
  [20, 0, 20, 20, 20, 20, 20, 25, 25],
  [20, 20, 0, 20, 20, 20, 20, 20, 25],
  [20, 20, 20, 0, 20, 20, 20, 20, 25],
  [20, 20, 20, 20, 0, 20, 20, 20, 20],
  [20, 20, 20, 20, 20, 0, 20, 20, 20],
  [20, 20, 20, 20, 20, 20, 0, 20, 20],
  [25, 25, 20, 20, 20, 20, 20, 0, 20],
  [25, 25, 25, 25, 20, 20, 20, 20, 0],
];

const SANYING_TRIANGLE: readonly (readonly number[])[] = [
  [20],
  [20, 20],
  [20, 20, 20],
  [20, 20, 20, 20],
  [25, 20, 20, 20, 20],
  [25, 25, 20, 20, 20, 20],
  [30, 30, 25, 25, 25, 20, 20],
  [30, 30, 30, 25, 25, 20, 20, 20],
  [35, 30, 30, 25, 25, 25, 20, 20, 20],
  [35, 35, 30, 30, 30, 25, 25, 20, 20, 20],
  [35, 35, 35, 30, 30, 30, 25, 20, 20, 20, 20],
];

function sanyingMatrix(): number[][] {
  const size = SANYING_TRIANGLE.length + 1;
  const matrix = Array.from({ length: size }, () => new Array<number>(size).fill(0));
  SANYING_TRIANGLE.forEach((row, i) => row.forEach((fare, j) => {
    matrix[i + 1][j] = fare;
    matrix[j][i + 1] = fare;
  }));
  return matrix;
}

const TABLES: Record<NtmetroFareNetwork, { stations: readonly MetroStation[]; matrix: readonly (readonly number[])[] }> = {
  danhai: { stations: DANHAI_STATIONS, matrix: DANHAI_MATRIX },
  ankeng: { stations: ANKENG_STATIONS, matrix: ANKENG_MATRIX },
  sanying: { stations: SANYING_STATIONS, matrix: sanyingMatrix() },
};

function isFareNetwork(network: MetroNetwork): network is NtmetroFareNetwork {
  return network in TABLES;
}

export function fareBetween(network: MetroNetwork, fromCode: string, toCode: string): number | undefined {
  if (!isFareNetwork(network) || fromCode === toCode) return undefined;
  const { stations, matrix } = TABLES[network];
  const from = stations.findIndex((s) => s.codes.includes(fromCode));
  const to = stations.findIndex((s) => s.codes.includes(toCode));
  if (from < 0 || to < 0) return undefined;
  return matrix[from][to];
}

export function bakedFares(network: NtmetroFareNetwork): Map<string, number> {
  const { stations, matrix } = TABLES[network];
  const out = new Map<string, number>();
  stations.forEach((from, i) => stations.forEach((to, j) => {
    if (i !== j) out.set(`${from.codes[0]}>${to.codes[0]}`, matrix[i][j]);
  }));
  return out;
}

const SENTENCE = /^(?:[A-Z]{1,2}\d{2})?(.+?)至(.+?)(?:等站皆為|站為|為)(\d+)元$/u;

export function parseFareSentences(text: string, stations: readonly MetroStation[]): Map<string, number> {
  const byName = new Map(stations.map((s) => [s.zh, s.codes[0]]));
  const code = (name: string) => {
    const found = byName.get(name.trim().replace(/站$/u, ''));
    if (!found) throw new Error(`Fare text names an unknown station "${name}"`);
    return found;
  };
  const out = new Map<string, number>();
  for (const raw of text.split(/\r?\n/u)) {
    const line = raw.replace(/\s+/gu, '');
    if (!line.includes('元')) continue;
    const match = SENTENCE.exec(line);
    if (!match) throw new Error(`Unreadable fare sentence "${line}"`);
    const from = code(match[1]);
    for (const to of match[2].split('、')) out.set(`${from}>${code(to)}`, Number(match[3]));
  }
  return out;
}

const CARD_CONCESSION = 0.4;
const SINGLE_CONCESSION = 0.5;
const DAY_PASS: Record<NtmetroFareNetwork, number> = { danhai: 50, ankeng: 50, sanying: 60 };
const BICYCLE_TICKET_NTD = 50;

export function ntmetroTickets(network: MetroNetwork, fare: number): TicketPrice[] {
  if (!isFareNetwork(network)) return [];
  const card = Math.round(fare * CARD_CONCESSION * 100) / 100;
  const single = fare * SINGLE_CONCESSION;
  return [
    { kind: '敬老卡／愛心卡／愛心陪伴卡（電子票證4折）', ntd: card },
    { kind: '新北市兒童卡／臺北市兒童優惠卡（4折）', ntd: card },
    ...(Number.isInteger(single) ? [{ kind: '優待單程票（敬老／愛心，5折）', ntd: single }] : []),
    { kind: network === 'sanying' ? '三鶯線一日票' : '輕軌一日票（淡海＋安坑）', ntd: DAY_PASS[network] },
    ...(network === 'sanying' ? [] : [{ kind: '自行車單程票', ntd: BICYCLE_TICKET_NTD }]),
  ];
}
