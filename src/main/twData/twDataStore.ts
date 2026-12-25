import * as path from 'node:path';
import { app } from 'electron';
import { sendLog } from '../helpers';
import { DatasetStore } from './datasetStore';
import { TW_DATA_DIR_NAME } from './twDataPaths';

let store: DatasetStore | null = null;

export function twDataDir(): string {
  return path.join(app.getPath('userData'), TW_DATA_DIR_NAME);
}

export function twDataStore(): DatasetStore {
  store ??= new DatasetStore({ dir: twDataDir(), log: sendLog });
  return store;
}
