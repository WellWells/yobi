import * as path from 'node:path';
import { getFlowDataDir } from '../flow/paths';

export const HISTORY_DIR_NAME = 'history';

export function historyRoot(): string {
  return path.join(getFlowDataDir(), HISTORY_DIR_NAME);
}

export function conversationHistoryRoot(): string {
  return path.join(historyRoot(), 'conversations');
}

export function flowHistoryRoot(): string {
  return path.join(historyRoot(), 'flows');
}
