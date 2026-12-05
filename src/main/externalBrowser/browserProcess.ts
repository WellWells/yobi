import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { BrowserClosedError, CdpPipe } from './cdpPipe';

export const BROWSER_FLAGS = [
  '--no-first-run',
  '--no-default-browser-check',
  '--no-startup-window',
  '--mute-audio',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--disable-background-timer-throttling',
] as const;

export function browserArgs(profileDir: string): string[] {
  return [`--user-data-dir=${profileDir}`, '--remote-debugging-pipe', ...BROWSER_FLAGS];
}

const LAUNCH_TIMEOUT_MS = 20_000;
const CLOSE_WAIT_MS = 5_000;
const RELAUNCH_WAIT_MS = 1_500;
const STDERR_LINES = 8;

export class BrowserLaunchError extends Error {
  constructor(readonly exe: string, detail: string) {
    super(`The browser could not be started (${detail})`);
    this.name = 'BrowserLaunchError';
  }
}

export interface BrowserLease {
  cdp: CdpPipe;
  pid: number;
  release(): Promise<void>;
}

interface Running {
  exe: string;
  child: ChildProcess;
  cdp: CdpPipe;
  users: number;
  exited: Promise<void>;
  stderr: string[];
  closing: boolean;
}

const running = new Map<string, Running>();
const starting = new Map<string, Promise<Running>>();

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function launchOnce(exe: string, profileDir: string): Promise<Running> {
  return new Promise<Running>((resolve, reject) => {
    let child: ChildProcess;
    try {
      child = spawn(exe, browserArgs(profileDir), { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
    } catch (err) {
      reject(new BrowserLaunchError(exe, err instanceof Error ? err.message : String(err)));
      return;
    }
    const stderr: string[] = [];
    child.stderr?.on('data', (data: Buffer) => {
      stderr.push(...String(data).split(/\r?\n/).filter(Boolean));
      stderr.splice(0, Math.max(0, stderr.length - STDERR_LINES));
    });
    const cdp = new CdpPipe(child.stdio[3] as Writable, child.stdio[4] as Readable);
    const exited = new Promise<void>((done) => {
      child.once('exit', () => done());
      child.once('error', () => done());
    });
    let failure = '';
    child.once('error', (err) => { failure = err.message; });
    const entry: Running = { exe, child, cdp, users: 0, exited, stderr, closing: false };
    void exited.then(() => {
      cdp.close();
      if (running.get(profileDir) === entry) running.delete(profileDir);
    });
    const timer = setTimeout(() => child.kill(), LAUNCH_TIMEOUT_MS);
    cdp.send('Browser.getVersion').then(
      () => { clearTimeout(timer); resolve(entry); },
      () => {
        clearTimeout(timer);
        child.kill();
        reject(new BrowserLaunchError(exe, failure || stderr.at(-1) || 'no answer on the DevTools pipe'));
      },
    );
  });
}

async function launch(exe: string, profileDir: string): Promise<Running> {
  await mkdir(profileDir, { recursive: true });
  try {
    return await launchOnce(exe, profileDir);
  } catch (err) {
    await delay(RELAUNCH_WAIT_MS);
    try {
      return await launchOnce(exe, profileDir);
    } catch {
      throw err;
    }
  }
}

async function closeRunning(entry: Running): Promise<void> {
  entry.closing = true;
  if (entry.child.exitCode === null && !entry.cdp.isClosed) void entry.cdp.send('Browser.close').catch(() => undefined);
  const gone = await Promise.race([entry.exited.then(() => true), delay(CLOSE_WAIT_MS).then(() => false)]);
  if (!gone) {
    entry.child.kill();
    await entry.exited;
  }
}

function untilStopped(start: Promise<Running>, signal: AbortSignal | undefined): Promise<Running> {
  if (!signal) return start;
  return new Promise<Running>((resolve, reject) => {
    const onAbort = (): void => {
      reject(signal.reason ?? new Error('Browser start stopped'));
      start.then((started) => {
        setTimeout(() => {
          if (started.users === 0 && !started.closing) void closeRunning(started);
        }, 0);
      }, () => undefined);
    };
    if (signal.aborted) return onAbort();
    signal.addEventListener('abort', onAbort, { once: true });
    start.then(
      (started) => { signal.removeEventListener('abort', onAbort); resolve(started); },
      (err: unknown) => { signal.removeEventListener('abort', onAbort); reject(err); },
    );
  });
}

export async function acquireBrowser(exe: string, profileDir: string, signal?: AbortSignal): Promise<BrowserLease> {
  signal?.throwIfAborted();
  let entry = running.get(profileDir);
  if (entry && (entry.closing || entry.cdp.isClosed || entry.exe !== exe)) {
    if (entry.closing || entry.users === 0 || entry.cdp.isClosed) await closeRunning(entry);
    else throw new BrowserLaunchError(exe, 'another browser is still in use on this profile');
    entry = undefined;
  }
  if (!entry) {
    let start = starting.get(profileDir);
    if (!start) {
      start = launch(exe, profileDir).then((started) => {
        running.set(profileDir, started);
        return started;
      }).finally(() => starting.delete(profileDir));
      starting.set(profileDir, start);
    }
    entry = await untilStopped(start, signal);
  }
  const held = entry;
  held.users++;
  let released = false;
  return {
    cdp: held.cdp,
    pid: held.child.pid ?? 0,
    async release() {
      if (released) return;
      released = true;
      held.users--;
      if (held.users > 0) return;
      await closeRunning(held);
    },
  };
}

export async function closeAllBrowsers(): Promise<void> {
  await Promise.all([...starting.values()].map((start) => start.catch(() => undefined)));
  await Promise.all([...running.values()].map((entry) => closeRunning(entry)));
}

export async function closeBrowser(profileDir: string): Promise<void> {
  await starting.get(profileDir)?.catch(() => undefined);
  const entry = running.get(profileDir);
  if (entry) await closeRunning(entry);
}

export function isBrowserClosed(err: unknown): boolean {
  return err instanceof BrowserClosedError;
}

const PROBE_TIMEOUT_MS = 10_000;

export async function probeBrowser(exe: string): Promise<string | null> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'yobi-browser-check-'));
  let child: ChildProcess | null = null;
  try {
    child = spawn(exe, [...browserArgs(dir), '--headless=new'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
    child.once('error', () => undefined);
    const cdp = new CdpPipe(child.stdio[3] as Writable, child.stdio[4] as Readable);
    const answer = await Promise.race([
      cdp.send<{ product?: string }>('Browser.getVersion').catch(() => null),
      delay(PROBE_TIMEOUT_MS).then(() => null),
    ]);
    if (answer) await Promise.race([cdp.send('Browser.close').catch(() => undefined), delay(2_000)]);
    return answer?.product ?? null;
  } catch {
    return null;
  } finally {
    if (child && child.exitCode === null) child.kill();
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
  }
}
