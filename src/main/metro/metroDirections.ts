import { KLRT_RING, KRTC_LINE_ORDER } from './krtcStations';
import type { MetroNetwork, MetroStation } from './metroTypes';
import { ANKENG_LINE, DANHAI_BLUE, DANHAI_GREEN, SANYING_LINE } from './ntmetroStations';
import { TMRT_STATIONS } from './tmrtStations';
import { TRTC_STATIONS } from './trtcStations';
import { TYMC_STATIONS } from './tymcStations';

interface LineOrder {
  line: string;
  codes: readonly string[];
  ring?: boolean;
}

function byNumber(codes: readonly string[]): string[] {
  return [...codes].sort((a, b) => Number(a.replace(/\D/gu, '')) - Number(b.replace(/\D/gu, '')));
}

function trtcLines(): LineOrder[] {
  const codes = TRTC_STATIONS.flatMap((s) => s.codes);
  const main = (prefix: string, keep: (n: number) => boolean = () => true): string[] =>
    byNumber(codes.filter((c) => new RegExp(`^${prefix}\\d+$`, 'u').test(c) && keep(Number(c.slice(prefix.length)))));
  return [
    { line: 'BR', codes: main('BR') },
    { line: 'R', codes: main('R') },
    { line: 'R', codes: ['R22', 'R22A'] },
    { line: 'G', codes: main('G') },
    { line: 'G', codes: ['G03', 'G03A'] },
    { line: 'O', codes: main('O', (n) => n < 50) },
    { line: 'O', codes: main('O', (n) => n <= 12 || n >= 50) },
    { line: 'BL', codes: main('BL') },
    { line: 'Y', codes: main('Y') },
  ];
}

const LINES: Readonly<Record<MetroNetwork, readonly LineOrder[]>> = {
  trtc: trtcLines(),
  tymc: [{ line: 'A', codes: TYMC_STATIONS.map((s) => s.codes[0]) }],
  danhai: [{ line: 'V', codes: DANHAI_GREEN }, { line: 'V', codes: DANHAI_BLUE }],
  ankeng: [{ line: 'K', codes: ANKENG_LINE }],
  sanying: [{ line: 'LB', codes: SANYING_LINE }],
  tmrt: [{ line: 'G', codes: TMRT_STATIONS.map((s) => s.codes[0]) }],
  krtc: [{ line: 'R', codes: KRTC_LINE_ORDER.R }, { line: 'O', codes: KRTC_LINE_ORDER.O }],
  klrt: [{ line: 'C', codes: KLRT_RING, ring: true }],
};

const lineLetters = (code: string): string => code.replace(/\d.*$/u, '');

function along(codes: readonly string[], from: string, to: string): string[] {
  const [start, stop] = [codes.indexOf(from), codes.indexOf(to)];
  if (start < 0 || stop < 0) return [];
  return start <= stop ? codes.slice(start, stop + 1) : codes.slice(stop, start + 1).reverse();
}

export function trainPath(network: MetroNetwork, from: readonly string[], end: string): string[] {
  const start = from.find((code) => lineLetters(code) === lineLetters(end));
  if (!start || start === end) return [];
  return LINES[network].map(({ codes }) => along(codes, start, end)).find((path) => path.length > 0) ?? [];
}

export interface Direction {
  line: string;
  via: string;
  ends: string[];
  ringWay?: '順行' | '逆行';
}

function airportDirections(code: string, order: readonly string[]): Direction[] {
  const at = order.indexOf(code);
  if (at < 0) return [];
  const a13 = order.indexOf('A13');
  const out: Direction[] = [];
  if (at > 0) out.push({ line: 'A', via: order[0], ends: [order[0]] });
  const outbound = at < a13 ? order[a13] : order[order.length - 1];
  const ends = at < a13 ? [order[a13], order[order.length - 1]] : [order[order.length - 1]];
  if (at < order.length - 1) out.push({ line: 'A', via: outbound, ends });
  return out;
}

export function stationDirections(station: MetroStation): Direction[] {
  const lines = LINES[station.network];
  if (station.network === 'tymc') return airportDirections(station.codes[0], lines[0].codes);
  const byVia = new Map<string, Direction>();
  for (const { line, codes, ring } of lines) {
    const at = codes.findIndex((c) => station.codes.includes(c));
    if (at < 0) continue;
    if (ring) {
      byVia.set(codes[(at + 1) % codes.length], { line, via: codes[(at + 1) % codes.length], ends: [], ringWay: '順行' });
      byVia.set(codes[(at - 1 + codes.length) % codes.length], { line, via: codes[(at - 1 + codes.length) % codes.length], ends: [], ringWay: '逆行' });
      continue;
    }
    for (const [next, end] of [[at + 1, codes.length - 1], [at - 1, 0]] as const) {
      if (next < 0 || next >= codes.length) continue;
      const via = codes[next];
      const held = byVia.get(via);
      if (held) {
        if (!held.ends.includes(codes[end])) held.ends.push(codes[end]);
      } else {
        byVia.set(via, { line, via, ends: [codes[end]] });
      }
    }
  }
  return [...byVia.values()];
}
