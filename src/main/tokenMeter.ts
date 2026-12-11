import { AsyncLocalStorage } from 'node:async_hooks';
import { estimateTokens } from '../shared/tokenEstimate';
import type { TokenUsage } from '../shared/tokenEstimate';
import { noteSpentBefore } from './tokenSpent';

type TokenSink = (input: number, output: number) => void;

let sink: TokenSink | null = null;

interface Scope {
  input: number;
  output: number;
  exact: boolean;
  cached?: number;
  parent?: Scope;
}

const scopes = new AsyncLocalStorage<Scope>();

export function setTokenSink(next: TokenSink | null): void {
  sink = next;
}

function report(input: number, output: number, exact: boolean, cached?: number): void {
  for (let scope = scopes.getStore(); scope; scope = scope.parent) {
    scope.input += input;
    scope.output += output;
    if (!exact) scope.exact = false;
    if (cached !== undefined) scope.cached = (scope.cached ?? 0) + cached;
  }
  sink?.(input, output);
}

export function meterReported(input: number, output: number, cached?: number): void {
  report(input, output, true, cached);
}

export function meterText(prompt: string, response: string): void {
  if (!sink && !scopes.getStore()) return;
  report(estimateTokens(prompt), estimateTokens(response), false);
}

export function currentScopeTokens(): { input: number; output: number } | null {
  const scope = scopes.getStore();
  return scope ? { input: scope.input, output: scope.output } : null;
}

function usageOf({ input, output, exact, cached }: Scope): TokenUsage {
  return { input, output, exact, ...(cached === undefined ? {} : { cached }) };
}

export async function measureTokens<T>(fn: () => Promise<T>): Promise<{ result: T; usage: TokenUsage }> {
  const scope: Scope = { input: 0, output: 0, exact: true, parent: scopes.getStore() };
  try {
    const result = await scopes.run(scope, fn);
    return { result, usage: usageOf(scope) };
  } catch (err) {
    noteSpentBefore(err, usageOf(scope));
    throw err;
  }
}
