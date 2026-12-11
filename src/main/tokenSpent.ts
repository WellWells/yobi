import type { TokenUsage } from '../shared/tokenEstimate';

const spentBeforeFailing = new WeakMap<object, TokenUsage>();

export function noteSpentBefore(err: unknown, usage: TokenUsage): void {
  if (err !== null && typeof err === 'object') spentBeforeFailing.set(err, usage);
}

export function usageSpentBy(err: unknown): TokenUsage | undefined {
  return err !== null && typeof err === 'object' ? spentBeforeFailing.get(err) : undefined;
}
