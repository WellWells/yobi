export interface StoreOffer {
  title: string;
  price: number;
  priceMax?: number;
  listPrice?: number;
  inStock: boolean | null;
  url: string;
  asOf?: string;
  history?: Array<{ date: string; price: number }>;
  about?: string;
  seller?: string;
}

export interface PriceOffer extends StoreOffer {
  store: string;
  via?: string;
  unit?: string;
  unitPrice?: number;
}

export type StoreStatus = 'ok' | 'empty' | 'refused' | 'down' | 'timeout' | 'changed';

export interface StoreResult {
  id: string;
  store: string;
  status: StoreStatus;
  found?: number;
  count: number;
  lowest?: number;
  ms: number;
  detail?: string;
}

export interface StoreResponse {
  status: number;
  text: string;
}

export interface StoreRequest {
  headers?: Record<string, string>;
  post?: { contentType: string; body: string };
}

export type StoreFetch = (url: string, request?: StoreRequest) => Promise<StoreResponse>;

export interface StoreReader {
  id: string;
  name: string;
  search: (query: string, fetch: StoreFetch) => Promise<StoreOffer[]>;
}

export type StoreFailure = Exclude<StoreStatus, 'ok' | 'empty'>;

export class StoreReadError extends Error {
  constructor(readonly kind: StoreFailure, detail: string) {
    super(detail);
    this.name = 'StoreReadError';
  }
}
