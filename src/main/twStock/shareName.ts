import type { DatasetStore } from '../twData/datasetStore';
import { twDataStore } from '../twData/twDataStore';
import { STOCK_DATASETS } from './stockDatasets';

export async function officialShareName(symbol: string, store: Pick<DatasetStore, 'read'> = twDataStore()): Promise<string | null> {
  const [code, suffix] = symbol.toUpperCase().split('.');
  const { twse, tpex } = STOCK_DATASETS.quotes;
  let failure: unknown;
  let read = 0;
  for (const file of suffix === 'TWO' ? [tpex, twse] : [twse, tpex]) {
    try {
      const name = (await store.read(file)).value.rows.find((row) => row.code === code)?.name;
      if (name) return name;
      read += 1;
    } catch (err: unknown) {
      failure = err;
    }
  }
  if (read === 0) throw failure;
  return null;
}
