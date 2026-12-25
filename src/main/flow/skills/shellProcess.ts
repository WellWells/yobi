import { spawn } from 'node:child_process';
import { killProcessTree } from '../../managedTools/processTree';
import { FlowAbortError } from '../runtime';

const KILL_WAIT_MS = 1_000;
const MAX_OUTPUT_BYTES = 1024 * 1024;

export interface ShellProcessOptions {
  timeoutMs: number;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
  shell?: string;
  platform?: NodeJS.Platform;
}

export function commandRan(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return 'killed' in err || (err as { code?: unknown }).code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER';
}

export function runShellProcess(file: string, args: readonly string[], options: ShellProcessOptions): Promise<{ stdout: Buffer; stderr: Buffer }> {
  const { timeoutMs, cwd, env, signal, shell, platform = process.platform } = options;
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new FlowAbortError());
      return;
    }
    const child = spawn(file, [...args], { cwd, env, shell, windowsHide: true, detached: platform !== 'win32' });
    const output = { stdout: [] as Buffer[], stderr: [] as Buffer[] };
    let timedOut = false;
    let failure: Error | null = null;
    let settled = false;
    let giveUp: ReturnType<typeof setTimeout> | null = null;

    const settle = (code: number | null, exitSignal: NodeJS.Signals | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(limit);
      if (giveUp) clearTimeout(giveUp);
      signal?.removeEventListener('abort', stop);
      child.stdout?.destroy();
      child.stderr?.destroy();
      const stdout = Buffer.concat(output.stdout);
      const stderr = Buffer.concat(output.stderr);
      if (signal?.aborted) {
        reject(new FlowAbortError());
      } else if (failure) {
        reject(Object.assign(failure, { stdout, stderr }));
      } else if (timedOut || code !== 0) {
        const message = `Command failed: ${[file, ...args].join(' ')}\n${stderr.toString()}`;
        reject(Object.assign(new Error(message), { code, killed: timedOut, signal: exitSignal, stdout, stderr }));
      } else {
        resolve({ stdout, stderr });
      }
    };

    const outOfReach = (): boolean => platform === 'win32' && child.exitCode !== null;
    const stop = (): void => {
      if (child.pid && !outOfReach()) killProcessTree(child.pid, platform);
      giveUp ??= setTimeout(() => settle(child.exitCode, child.signalCode), KILL_WAIT_MS);
    };
    const limit = setTimeout(() => {
      timedOut = !outOfReach();
      stop();
    }, timeoutMs);
    signal?.addEventListener('abort', stop, { once: true });

    for (const stream of ['stdout', 'stderr'] as const) {
      let size = 0;
      child[stream]?.on('data', (chunk: Buffer) => {
        if (failure) return;
        output[stream].push(chunk);
        size += chunk.length;
        if (size <= MAX_OUTPUT_BYTES) return;
        failure = Object.assign(new RangeError(`${stream} maxBuffer length exceeded`), { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' });
        stop();
      });
    }
    child.on('error', (err) => {
      failure ??= err;
      settle(null, null);
    });
    child.once('close', settle);
  });
}
