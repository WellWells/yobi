import { AsyncLocalStorage } from 'node:async_hooks';

export type SeenOutcome = 'ack' | 'failed' | 'unreached';

export type SettleSeen = (outcomes: Map<string, SeenOutcome>) => Promise<void>;

interface HandedBatch {
  stepId: string;
  links: Set<string>;
  settle: SettleSeen;
  settled: Set<string>;
  looped: boolean;
  untilFinished: boolean;
}

export class SeenLedger {
  private readonly batches: HandedBatch[] = [];
  private ended = false;

  register(links: string[], settle: SettleSeen, { untilFinished = false, stepId = '' }: { untilFinished?: boolean; stepId?: string } = {}): void {
    if (links.length === 0) return;
    if (this.ended) {
      void settle(new Map(links.map((link) => [link, 'unreached']))).catch(() => undefined);
      return;
    }
    this.batches.push({ stepId, links: new Set(links), settle, settled: new Set(), looped: false, untilFinished });
  }

  async settleItem(link: string, outcome: Exclude<SeenOutcome, 'unreached'>, sources?: ReadonlySet<string>): Promise<void> {
    const key = link.trim();
    const holding = this.batches.filter((batch) => batch.links.has(key));
    const own = holding.filter((batch) => sources?.has(batch.stepId));
    for (const batch of own.length > 0 ? own : holding) {
      batch.looped = true;
      if (batch.settled.has(key)) continue;
      batch.settled.add(key);
      await batch.settle(new Map([[key, outcome]]));
    }
  }

  mark(): number {
    return this.batches.length;
  }

  async settlePass(since: number, outcome: Exclude<SeenOutcome, 'unreached'>): Promise<void> {
    for (const batch of this.batches.slice(since)) {
      if (!batch.untilFinished) continue;
      const left = [...batch.links].filter((link) => !batch.settled.has(link));
      if (left.length === 0) continue;
      for (const link of left) batch.settled.add(link);
      await batch.settle(new Map(left.map((link) => [link, outcome])));
    }
  }

  async settleRun(whole: SeenOutcome, finished = false): Promise<void> {
    this.ended = true;
    let failure: unknown;
    for (const batch of this.batches) {
      const outcomes = new Map<string, SeenOutcome>();
      for (const link of batch.links) {
        if (!batch.settled.has(link)) outcomes.set(link, batch.looped ? 'unreached' : batch.untilFinished && finished ? 'ack' : whole);
      }
      if (outcomes.size === 0) continue;
      for (const link of outcomes.keys()) batch.settled.add(link);
      await batch.settle(outcomes).catch((err: unknown) => { failure ??= err; });
    }
    if (failure !== undefined) throw failure;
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
