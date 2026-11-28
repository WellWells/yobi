import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { BrowserClosedError, CdpPipe } from './cdpPipe';

/*
 * The one browser process Yobi runs on a profile folder of its own. A user-data-dir holds one
 * process at a time (a second launch hands its command line to the first and exits), so every
 * user of a folder borrows the same process: the first borrower starts it, the last one to give
 * it back closes it (an idle browser only holds memory). A read waiting its turn holds a lease
 * too, so the browser is not closed and started again between two reads. The browser exits by
 * itself when the process holding its pipe dies, so a crashed Yobi leaves nothing behind and
 * nothing is ever killed by pid.
 */

export const BROWSER_FLAGS = [
  '--no-first-run',
  '--no-default-browser-check',
  // Without it a fresh Edge profile opens a sync confirmation page next to the first window.
  '--no-startup-window',
  '--mute-audio',
  // A read's window sits off the screen: without these the player is throttled (manifest 4.5 s → 10 s).
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--disable-background-timer-throttling',
] as const;

/** Everything the browser is started with; never a debugging port. */
export function browserArgs(profileDir: string): string[] {
  return [`--user-data-dir=${profileDir}`, '--remote-debugging-pipe', ...BROWSER_FLAGS];
}

/** A cold start of a new profile answered in 0.4 s; this covers a slow disk or antivirus scan. */
const LAUNCH_TIMEOUT_MS = 20_000;
const CLOSE_WAIT_MS = 5_000;
/** A process still shutting down holds the folder for a moment; one retry after this long. */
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
  /** Gives the browser back; the last lease closes it. Safe to call more than once. */
  release(): Promise<void>;
}

interface Running {
  exe: string;
  child: ChildProcess;
  cdp: CdpPipe;
  users: number;
  exited: Promise<void>;
  stderr: string[];
  /** Being closed: a new borrower waits for it to exit and starts a fresh one. */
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
    // The folder may still be held by a browser that is shutting down (closed a moment ago).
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
  // Not awaited: a browser that never answers is killed below rather than waited for.
  if (entry.child.exitCode === null && !entry.cdp.isClosed) void entry.cdp.send('Browser.close').catch(() => undefined);
  const gone = await Promise.race([entry.exited.then(() => true), delay(CLOSE_WAIT_MS).then(() => false)]);
  if (!gone) {
    entry.child.kill();
    await entry.exited;
  }
}

/**
 * The started browser, or the stop reason as soon as `signal` fires. A browser stopped waiting for
 * still comes up; it is closed then unless someone else took it meanwhile (they take it in the
 * same turn it comes up, so one turn later is checked).
 */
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

/** Borrows the browser running on `profileDir`, starting `exe` on it when none is. */
export async function acquireBrowser(exe: string, profileDir: string, signal?: AbortSignal): Promise<BrowserLease> {
  signal?.throwIfAborted();
  let entry = running.get(profileDir);
  if (entry && (entry.closing || entry.cdp.isClosed || entry.exe !== exe)) {
    // Closing, closed by the user, or another browser was chosen: wait for it to be gone, then start anew.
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

/** Closes every browser Yobi started (app quit, factory reset, sign-out). */
export async function closeAllBrowsers(): Promise<void> {
  await Promise.all([...starting.values()].map((start) => start.catch(() => undefined)));
  await Promise.all([...running.values()].map((entry) => closeRunning(entry)));
}

/** Closes the browser on one profile folder, whoever is using it. */
export async function closeBrowser(profileDir: string): Promise<void> {
  await starting.get(profileDir)?.catch(() => undefined);
  const entry = running.get(profileDir);
  if (entry) await closeRunning(entry);
}

export function isBrowserClosed(err: unknown): boolean {
  return err instanceof BrowserClosedError;
}

const PROBE_TIMEOUT_MS = 10_000;

/**
 * Whether a program the user picked is a Chromium browser Yobi can drive: started headless on a
 * throwaway profile folder, it must answer `Browser.getVersion` over the pipe. Returns its product
 * string ("Edg/157.0…"), or null for anything else (Firefox, Safari, a program that is no browser).
 * The process is ended and the folder deleted either way.
 */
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
