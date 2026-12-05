import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolveTool, toolRunEnv, toolSpec } from '../managedTools';

const run = promisify(execFile);

const OFFICE_TEXT_TIMEOUT_MS = 60_000;
const OFFICE_TEXT_MAX_BUFFER = 32 * 1024 * 1024;
const OFFICE_TEXT_FILE = /\.(?:docx|xlsx|pptx)$/i;

export const OFFICE_TOOL_NEEDED = 'Word, Excel and PowerPoint files need OfficeCLI, which is not on this computer. Tell the user to turn on the Office files connector in Settings > Connectors and download it there.';

export function isOfficeTextFile(file: string): boolean {
  return OFFICE_TEXT_FILE.test(file);
}

export function withoutElementPaths(text: string): string {
  return text.replace(/^\[\/(?:[^[\]\r\n]|\[[^\]\r\n]*\])*\] ?/gm, '');
}

export async function readOfficeText(file: string, signal?: AbortSignal): Promise<string> {
  const copy = await resolveTool('officecli');
  if (!copy) throw new Error(OFFICE_TOOL_NEEDED);
  const { stdout } = await run(copy.path, ['view', file, 'text'], {
    env: toolRunEnv(toolSpec('officecli'), copy.source),
    timeout: OFFICE_TEXT_TIMEOUT_MS,
    maxBuffer: OFFICE_TEXT_MAX_BUFFER,
    windowsHide: true,
    encoding: 'utf8',
    ...(signal ? { signal } : {}),
  });
  return withoutElementPaths(stdout).trim();
}
