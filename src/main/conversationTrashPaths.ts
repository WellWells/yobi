import * as path from 'node:path';
import { getFlowDataDir } from './flow/paths';

export const TRASH_DIR_NAME = 'trash';

export function conversationTrashDir(): string {
  return path.join(getFlowDataDir(), TRASH_DIR_NAME, 'conversations');
}
