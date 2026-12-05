import type { WebContents } from 'electron';
import { withTimeout } from '../promiseRace';

export function automationHardTimeoutMs(timeoutMs: number): number {
  return Math.max(timeoutMs * 5, 300_000);
}

export async function executeAutomationWithTimeout<T>(
  wc: WebContents,
  script: string,
  timeoutMs: number,
  providerLabel: string,
): Promise<T> {
  const hardTimeoutMs = automationHardTimeoutMs(timeoutMs);
  try {
    return (await withTimeout(
      wc.executeJavaScript(script, true),
      hardTimeoutMs,
      () => new Error(`${providerLabel} automation timed out (Node side)`),
    )) as T;
  } catch (err: unknown) {
    throw new Error(`${providerLabel} automation failed: ${(err as Error).message}`);
  }
}

export function executeWithTimeout<T>(wc: WebContents, script: string, timeoutMs: number): Promise<T> {
  return withTimeout(
    wc.executeJavaScript(script, true) as Promise<T>,
    timeoutMs,
    () => new Error(`timed out after ${timeoutMs} ms`),
  );
}

export async function countElements(wc: WebContents, selector: string): Promise<number> {
  try {
    return (await wc.executeJavaScript(
      `document.querySelectorAll(${JSON.stringify(selector)}).length`,
      false,
    )) as number;
  } catch {
    return 0;
  }
}

async function countEach(wc: WebContents, selectors: readonly string[]): Promise<number[]> {
  try {
    const counts = (await wc.executeJavaScript(
      `${JSON.stringify(selectors)}.map(function (s) { return document.querySelectorAll(s).length; })`,
      false,
    )) as unknown;
    if (Array.isArray(counts) && counts.length === selectors.length) {
      return counts.map((n) => (typeof n === 'number' ? n : 0));
    }
  } catch {
  }
  return selectors.map(() => 0);
}

const SETTLE_INTERVAL_MS = 200;
const SETTLE_SAMPLES = 3;
const SETTLE_TIMEOUT_MS = 8_000;

export async function settledElementCounts(wc: WebContents, selectors: readonly string[]): Promise<number[]> {
  const deadline = Date.now() + SETTLE_TIMEOUT_MS;
  let counts = await countEach(wc, selectors);
  let stable = 1;
  while (stable < SETTLE_SAMPLES && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, SETTLE_INTERVAL_MS));
    const current = await countEach(wc, selectors);
    if (current.every((n, i) => n === counts[i])) {
      stable += 1;
      continue;
    }
    counts = current;
    stable = 1;
  }
  return counts;
}

export async function anchorCounts(
  wc: WebContents,
  selectors: readonly string[],
  mayStillRender: boolean,
): Promise<number[]> {
  return mayStillRender ? settledElementCounts(wc, selectors) : countEach(wc, selectors);
}

export async function dispatchFocusEvents(wc: WebContents): Promise<void> {
  await wc.executeJavaScript(`
    window.dispatchEvent(new FocusEvent('focus', { bubbles: false }));
    document.dispatchEvent(new FocusEvent('focus', { bubbles: true }));
  `, false);
}
