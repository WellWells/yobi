import type { MetroWidget } from '../../shared/widgets/metro';
import { formatClock } from '../rail/railTime';
import { clockText, stationText } from './metroFormat';
import { stationDirections } from './metroDirections';
import type { Direction } from './metroDirections';
import { NETWORK_INFO } from './metroNetworks';
import type { TransferLink } from './metroNetworks';
import type { LegQuote, MetroDeps, MetroNetwork, MetroStation, NetworkSource, QuoteWhen } from './metroTypes';

export interface BoardDeps extends MetroDeps {
  sources: Readonly<Record<MetroNetwork, NetworkSource>>;
  transfers: readonly TransferLink[];
  stationByCode: (network: MetroNetwork, code: string) => MetroStation | undefined;
}

const MAX_SHOWN = 3;

function label(direction: Direction, deps: BoardDeps, network: MetroNetwork): string {
  if (direction.ringWay) return direction.ringWay;
  const names = direction.ends.map((code) => deps.stationByCode(network, code)?.zh ?? code);
  return `往${names.join('／')}`;
}

function departureLine(quote: LegQuote): string[] {
  return (quote.departures ?? []).slice(0, MAX_SHOWN).map((d) => {
    const parts = [d.inMinutes !== undefined ? `${clockText(d.time)} (in ${d.inMinutes} min)` : clockText(d.time)];
    if (d.type) parts.push(d.type);
    if (d.toward) parts.push(`往${d.toward.replace(/^往/u, '')}`);
    return parts.join(' ');
  });
}

function transfersAt(station: MetroStation, deps: BoardDeps): string[] {
  return deps.transfers.flatMap((link) => {
    const [here, there] = link.a.network === station.network && station.codes.includes(link.a.code) ? [link.a, link.b]
      : link.b.network === station.network && station.codes.includes(link.b.code) ? [link.b, link.a] : [undefined, undefined];
    if (!here || !there) return [];
    const other = deps.stationByCode(there.network, there.code);
    return other ? [`${stationText(other)}（${NETWORK_INFO[other.network].zh}）`] : [];
  });
}

export interface ReadWay {
  station: MetroStation;
  direction: Direction;
  target?: MetroStation;
  quote?: LegQuote;
  error?: string;
}

async function readWay(station: MetroStation, direction: Direction, when: QuoteWhen, deps: BoardDeps): Promise<ReadWay> {
  const target = deps.stationByCode(station.network, direction.via);
  if (!target) return { station, direction, error: `no station ${direction.via}` };
  try {
    return { station, direction, target, quote: await deps.sources[station.network].quote(station, target, when, deps) };
  } catch (err) {
    return { station, direction, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function readStations(stations: readonly MetroStation[], when: QuoteWhen, deps: BoardDeps): Promise<ReadWay[]> {
  const read = await Promise.all(stations.map((station) => Promise.all(stationDirections(station).map((direction) => readWay(station, direction, when, deps)))));
  return read.flat();
}

export function stationBoards(stations: readonly MetroStation[], read: readonly ReadWay[], night: MetroWidget | null, deps: BoardDeps): {
  boards: Record<string, unknown>[];
  sources: string[];
} {
  const entryOf = (way: ReadWay): Record<string, unknown> => {
    const { station, direction, quote, error } = way;
    const head = { line: direction.line, toward: label(direction, deps, station.network) };
    if (!quote) return { ...head, error };
    const next = departureLine(quote);
    const drawn = night?.w[read.indexOf(way)];
    const [first, last] = drawn
      ? [drawn.f, drawn.e].map((minute) => minute !== undefined && formatClock(minute))
      : [quote.firstTrain, quote.lastTrain].map((time) => time && clockText(time));
    return { ...head, ...(next.length > 0 ? { next } : {}), ...(first ? { first_train: first } : {}), ...(last ? { last_train: last } : {}) };
  };
  const boards = stations.map((station) => {
    const ways = read.filter((way) => way.station === station);
    const notes = [...new Set(ways.flatMap(({ quote }) => quote?.notes ?? []))];
    const transfers = transfersAt(station, deps);
    return {
      station: `${stationText(station)}（${NETWORK_INFO[station.network].zh}）`,
      lines: station.lines,
      ...(transfers.length > 0 ? { transfer_to: transfers } : {}),
      directions: ways.map(entryOf),
      ...(notes.length > 0 ? { notes } : {}),
    };
  });
  return { boards, sources: [...new Set(read.flatMap(({ quote }) => quote?.sources ?? []))].slice(0, 8) };
}
