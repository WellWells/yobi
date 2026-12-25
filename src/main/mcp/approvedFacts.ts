import { AsyncLocalStorage } from 'node:async_hooks';

export type ApprovedFacts = Readonly<Record<string, unknown>>;

const current = new AsyncLocalStorage<ApprovedFacts>();

export function withApprovedFacts<T>(facts: ApprovedFacts | undefined, call: () => Promise<T>): Promise<T> {
  return facts ? current.run(facts, call) : call();
}

export function approvedFacts<T extends ApprovedFacts>(): T | undefined {
  return current.getStore() as T | undefined;
}
