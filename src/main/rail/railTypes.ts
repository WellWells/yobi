export type RailMode = 'thsr' | 'tra';

export type RailNode = `${RailMode}:${string}`;

export interface RailStop {
  node: RailNode;
  arr: number;
  dep: number;
}

export interface RailTrain {
  mode: RailMode;
  no: string;
  type: string;
  typeEn: string;
  stops: RailStop[];
  note?: string;
  serviceDay?: string;
}

export interface Leg {
  train: RailTrain;
  from: RailNode;
  to: RailNode;
  dep: number;
  arr: number;
}

export interface Journey {
  legs: Leg[];
  dep: number;
  arr: number;
  transfers: number;
}

export type TripSort = 'earliest_arrival' | 'shortest' | 'earliest_departure';
export type TimeIs = 'depart' | 'arrive';

export function railNode(mode: RailMode, id: string): RailNode {
  return `${mode}:${id}`;
}

export function nodeMode(node: RailNode): RailMode {
  return node.startsWith('thsr:') ? 'thsr' : 'tra';
}

export function nodeId(node: RailNode): string {
  return node.slice(node.indexOf(':') + 1);
}
