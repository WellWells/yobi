import { AsyncLocalStorage } from 'node:async_hooks';
import type { KeyTokenUsage, MetricDomain, MetricOutcome } from '../shared/types';
import { classifyFailure } from './metricsNormalize';
import { GEMINI_PROMPT_TOO_LONG } from './providers/geminiPromptTooLong';

const domains = new AsyncLocalStorage<MetricDomain>();

export function runInMetricDomain<T>(domain: MetricDomain, fn: () => Promise<T>): Promise<T> {
  return domains.run(domain, fn);
}

export function currentMetricDomain(): MetricDomain | null {
  return domains.getStore() ?? null;
}

export interface LlmMeterSinks {
  onRequest: (domain: MetricDomain, outcome: MetricOutcome) => void;
  onRun: (domain: MetricDomain, outcome: MetricOutcome) => void;
  onKeyResult: (keyId: string, outcome: MetricOutcome, tokens: KeyTokenUsage | null) => void;
  onKeyCooldown: (keyId: string) => void;
}

let sinks: LlmMeterSinks | null = null;

export function setLlmMeterSinks(next: LlmMeterSinks | null): void {
  sinks = next;
}

function isAbort(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  const name = err instanceof Error ? err.name : '';
  return name === 'AbortError' || name === 'FlowAbortError';
}

function refusedBeforeSending(err: unknown): boolean {
  return (err instanceof Error ? err.message : String(err)).includes(GEMINI_PROMPT_TOO_LONG);
}

export async function meterLlmRequest<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  const domain = currentMetricDomain();
  if (!domain) return fn();
  try {
    const result = await fn();
    sinks?.onRequest(domain, 'success');
    return result;
  } catch (err: unknown) {
    if (!isAbort(err, signal) && !refusedBeforeSending(err)) {
      sinks?.onRequest(domain, classifyFailure(err instanceof Error ? err.message : String(err)));
    }
    throw err;
  }
}

export function noteRunOutcome(domain: MetricDomain, outcome: MetricOutcome): void {
  sinks?.onRun(domain, outcome);
}

export function noteKeyResult(
  keyId: string | undefined,
  outcome: MetricOutcome,
  tokens: KeyTokenUsage | null = null,
): void {
  if (keyId) sinks?.onKeyResult(keyId, outcome, tokens);
}

export function noteKeyCooldown(keyId: string | undefined): void {
  if (keyId) sinks?.onKeyCooldown(keyId);
}
