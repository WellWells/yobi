import * as path from 'node:path';
import { getFlowDataDir } from './flow/paths';

export const FOLDER_STATE_FILE = 'conversation-folders.json';

export function folderStatePath(): string {
  return path.join(getFlowDataDir(), FOLDER_STATE_FILE);
}
