import { AsyncLocalStorage } from 'node:async_hooks';

export type SeenOutcome = 'ack' | 'failed' | 'unreached';

export type SettleSeen = (outcomes: Map<string, SeenOutcome>) => Promise<void>;

interface HandedBatch {
  links: Set<string>;
  settle: SettleSeen;
  settled: Set<string>;
  looped: boolean;
}

export class SeenLedger {
  private readonly batches: HandedBatch[] = [];

  register(links: string[], settle: SettleSeen): void {
    if (links.length === 0) return;
    this.batches.push({ links: new Set(links), settle, settled: new Set(), looped: false });
  }

  async settleItem(link: string, outcome: Exclude<SeenOutcome, 'unreached'>): Promise<void> {
    const key = link.trim();
    for (const batch of this.batches) {
      if (!batch.links.has(key)) continue;
      batch.looped = true;
      if (batch.settled.has(key)) continue;
      batch.settled.add(key);
      await batch.settle(new Map([[key, outcome]]));
    }
  }

  async settleRun(whole: SeenOutcome): Promise<void> {
    for (const batch of this.batches) {
      const outcomes = new Map<string, SeenOutcome>();
      for (const link of batch.links) {
        if (!batch.settled.has(link)) outcomes.set(link, batch.looped ? 'unreached' : whole);
      }
      if (outcomes.size === 0) continue;
      for (const link of outcomes.keys()) batch.settled.add(link);
      await batch.settle(outcomes);
    }
  }
}

const runLedger = new AsyncLocalStorage<SeenLedger>();

export function runWithSeenLedger<T>(ledger: SeenLedger, fn: () => Promise<T>): Promise<T> {
  return runLedger.run(ledger, fn);
}

export function currentSeenLedger(): SeenLedger | undefined {
  return runLedger.getStore();
}

export function loopItemLink(item: unknown): string {
  if (!item || typeof item !== 'object') return '';
  const link = (item as { link?: unknown }).link;
  return typeof link === 'string' ? link.trim() : '';
}
