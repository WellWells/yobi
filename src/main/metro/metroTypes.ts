import type { FetchFn } from '../rail/railHttp';

export type MetroNetwork = 'trtc' | 'tymc' | 'danhai' | 'ankeng' | 'sanying' | 'tmrt' | 'krtc' | 'klrt';

export type MetroNode = `${MetroNetwork}:${string}`;

export interface MetroStation {
  network: MetroNetwork;
  codes: readonly string[];
  zh: string;
  en: string;
  lines: readonly string[];
  ref?: string;
  formerZh?: readonly string[];
}

export function metroNode(network: MetroNetwork, code: string): MetroNode {
  return `${network}:${code}`;
}

export function stationNode(station: MetroStation): MetroNode {
  return metroNode(station.network, station.codes[0]);
}

export interface TicketPrice {
  kind: string;
  ntd: number;
}

export interface MetroDeparture {
  time: string;
  arrive?: string;
  type?: string;
  toward?: string;
  inMinutes?: number;
}

export interface MetroInterval {
  peak?: number;
  offPeak: number;
  late?: number;
  peakHours?: readonly string[];
}

export interface LegQuote {
  network: MetroNetwork;
  from: MetroNode;
  to: MetroNode;
  fare?: number;
  singleTicket?: number;
  tickets?: readonly TicketPrice[];
  minutes?: number;
  route?: string;
  quickest?: { route?: string };
  departures?: readonly MetroDeparture[];
  firstTrain?: string;
  lastTrain?: string;
  headway?: MetroInterval;
  notes?: readonly string[];
  caution?: string;
  sources: readonly string[];
}

export interface QuoteWhen {
  date: string;
  minutes: number;
  isNow: boolean;
}

export type MetroMemo = <T>(key: string, ttlMs: number, load: () => Promise<T>) => Promise<T>;

export interface MetroDeps {
  fetchFn: FetchFn;
  memo: MetroMemo;
  signal?: AbortSignal;
}

export interface MetroServiceDay {
  trains: readonly {
    minute: number;
    arrive?: number;
    type?: string;
  }[];
  line?: string;
  change?: string;
  guess?: boolean;
}

export interface NetworkSource {
  network: MetroNetwork;
  quote(from: MetroStation, to: MetroStation, when: QuoteWhen, deps: MetroDeps): Promise<LegQuote>;
  serviceDay?(from: MetroStation, to: MetroStation, date: string, deps: MetroDeps): Promise<MetroServiceDay | null>;
}

export type MetroOperator = 'trtc' | 'tymc' | 'ntmetro' | 'tmrt' | 'krtc';

export interface LineStatus {
  operator: MetroOperator;
  line: string;
  normal: boolean | null;
  text: string;
  source: string;
}

export interface StatusSource {
  operator: MetroOperator;
  status(deps: MetroDeps): Promise<LineStatus[]>;
}
