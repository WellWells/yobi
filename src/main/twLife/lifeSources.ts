import { errorText } from '../../shared/errorText';
import { sourceNote, type Dataset, type DatasetStore, type SourceNote, type UnreadSource } from '../twData/datasetStore';

export interface LifeDeps {
  store: DatasetStore;
  archiveDir?: string;
}

export const MINUTE = 60_000;
export const DAY = 86_400_000;

export function source<T>(
  id: string, name: string, url: string,
  page: string, parse: Dataset<T>['parse'],
  freshMs: number, maxStaleMs: number, dataDate: Dataset<T>['dataDate'] = () => null,
): Dataset<T> {
  return { id, name, url, page, parse, freshMs, maxStaleMs, dataDate, maxBytes: 12_000_000 };
}

export function empty(status: string, cities?: string[]) {
  return { status, cities, sources: [], unread: [], total: 0, shown: 0 };
}

export async function collect<T>(store: DatasetStore, datasets: Dataset<T>[]) {
  const sources: SourceNote[] = [];
  const unread: UnreadSource[] = [];
  const values: T[] = [];
  const settled = await Promise.allSettled(datasets.map((d) => store.read(d)));
  for (const [i, result] of settled.entries()) {
    if (result.status === 'rejected') {
      const { name, page } = datasets[i];
      unread.push({ name, url: page, error: errorText(result.reason) });
      continue;
    }
    sources.push(sourceNote(result.value));
    if (!result.value.stale?.expired) values.push(result.value.value);
  }
  return { sources, unread, values, complete: values.length === datasets.length };
}
