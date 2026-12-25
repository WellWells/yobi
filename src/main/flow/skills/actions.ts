import { clipboard } from 'electron';
import { prepareImageOutput } from '../../convert/imageTools';
import { sendLog, sendWebNotification } from '../../helpers';
import { clipboardLane } from '../lanes';
import { resolveDelayMs } from '../runtime';
import { throwIfStopped } from '../stopSignal';
import type { FlowExecutorDeps } from '../types';
import { FlowUserError } from '../userError';

export { execShell, execTrustedCalls } from './shellStep';
export type { TrustedCallsOptions } from './shellStep';
export { execBrowser, execBrowserOpen, execBrowserJs, execBrowserClose } from './browserStep';
export { execLlm } from './llmStep';
export { execBot, writtenInStep } from './botStep';

export function execClipboard(config: Record<string, string>): Promise<string> {
  return clipboardLane.runExclusive(async () => {
    throwIfStopped();
    const action = config.action ?? 'read';
    if (action === 'write') {
      await clipboard.writeText(config.text ?? '');
      return '';
    }
    return await clipboard.readText();
  });
}

export function execComment(config: Record<string, string>): string {
  return (config.note ?? '').trim();
}

export async function execDelay(config: Record<string, string>): Promise<string> {
  const ms = resolveDelayMs(config);
  await new Promise((resolve) => setTimeout(resolve, ms));
  return '';
}

export function execNotify(config: Record<string, string>): string {
  const title = config.title || 'Yobi';
  const body = config.body ?? '';
  sendWebNotification(title, body, 'info');
  sendLog(`📢 [Flow] ${title}: ${body}`);
  return body;
}

export async function execCapture(config: Record<string, string>, deps: FlowExecutorDeps, signal?: AbortSignal): Promise<string> {
  if (!deps.captureScreen) throw new Error('Screen capture requires captureScreen dependency');
  const format = config.format === 'jpg' ? 'jpg' : 'png';
  const outputDir = (config.output ?? '').trim();
  const file = await deps.captureScreen(format, outputDir || undefined);
  return config.imageCompression ? prepareImageOutput(file, config.imageCompression, signal) : file;
}

export function execLoop(config: Record<string, string>): string {
  const input = config.input ?? '';
  if (input.trim() === '{{}}') {
    throw new FlowUserError('flow.error.loopInputEmptyRef', {}, 'Loop input is an empty reference {{}} — choose the list to loop over');
  }
  return input;
}
