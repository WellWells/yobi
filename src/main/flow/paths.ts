import { app } from 'electron';
import { mkdtempSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

let testFlowDataDir: string | null = null;

function getTestFlowDataDir(): string {
  testFlowDataDir ??= mkdtempSync(path.join(os.tmpdir(), 'yobi-test-flow-'));
  return testFlowDataDir;
}

export function getFlowDataDir(): string {
  if (app.isPackaged) return app.getPath('userData');
  if (process.env.VITEST) return getTestFlowDataDir();
  return path.resolve('.');
}

export const CHECKPOINT_KINDS = [
  'rss',
  'rss_skipped',
  'scraper',
  'youtube_subs',
  'youtube_channels',
  'x_posts',
  'ptt_board',
  'on_change',
  'line_read',
  'mail_fetch',
  'price_search',
] as const;

export type CheckpointKind = (typeof CHECKPOINT_KINDS)[number];

const STEP_FILE_NAME_RE = /^[^\\/:*?"<>|\x00-\x1f]{1,100}$/;

export function getCheckpointPath(kind: CheckpointKind, stepId: string): string {
  if (typeof stepId !== 'string' || !STEP_FILE_NAME_RE.test(stepId) || !stepId.trim()) throw new Error('Invalid step id');
  return path.join(getFlowDataDir(), 'flow-checkpoints', `${kind}-${stepId}.json`);
}
