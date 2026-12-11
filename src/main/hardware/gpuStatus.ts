export interface GpuAdapter {
  luid: string;
  name: string;
  physical: boolean;
  memoryTotal: number;
  temperature: number | null;
}

export interface GpuStatus {
  name: string;
  memoryTotal: number;
  memoryUsed: number | null;
  usage: number | null;
  temperature: number | null;
}

export interface GpuNeed {
  usage: boolean;
  memory: boolean;
}

export const USAGE_SAMPLE_MS = 500;

export type CounterRow = readonly [instance: string, value: number];

const ENGINE = /(luid_0x[0-9a-f]+_0x[0-9a-f]+)_phys_(\d+_eng_\d+)/;
const ADAPTER = /luid_0x[0-9a-f]+_0x[0-9a-f]+/;

function usageByCard(rows: readonly CounterRow[]): Map<string, number> {
  const engines = new Map<string, { luid: string; total: number }>();
  for (const [instance, value] of rows) {
    const match = ENGINE.exec(instance.toLowerCase());
    if (!match) continue;
    const engine = engines.get(match[0]);
    if (engine) engine.total += value;
    else engines.set(match[0], { luid: match[1], total: value });
  }
  const cards = new Map<string, number>();
  for (const { luid, total } of engines.values()) {
    cards.set(luid, Math.max(cards.get(luid) ?? 0, Math.min(100, total)));
  }
  return cards;
}

function memoryByCard(rows: readonly CounterRow[]): Map<string, number> {
  const cards = new Map<string, number>();
  for (const [instance, value] of rows) {
    const luid = ADAPTER.exec(instance.toLowerCase())?.[0];
    if (luid) cards.set(luid, (cards.get(luid) ?? 0) + value);
  }
  return cards;
}

export function combineGpus(
  adapters: readonly GpuAdapter[],
  usageRows: readonly CounterRow[] | null,
  memoryRows: readonly CounterRow[] | null,
): GpuStatus[] {
  const usage = usageByCard(usageRows ?? []);
  const memory = memoryByCard(memoryRows ?? []);
  return adapters
    .filter((adapter) => adapter.physical)
    .map((adapter) => {
      const luid = adapter.luid.toLowerCase();
      return {
        name: adapter.name,
        memoryTotal: adapter.memoryTotal,
        memoryUsed: memory.size > 0 ? memory.get(luid) ?? 0 : null,
        usage: usage.size > 0 ? usage.get(luid) ?? 0 : null,
        temperature: adapter.temperature || null,
      };
    })
    .sort((a, b) => b.memoryTotal - a.memoryTotal);
}
