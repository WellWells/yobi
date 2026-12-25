import type { FlowDefinition } from '../../../../../../../shared/types';
import type { FlowMetricsSnapshot } from '../../../../../../../shared/flowMetrics';
import { toIsoDate } from '../../../../../../../shared/localTime';

export interface FlowTokenRow {
  flowId: string;
  name: string;
  total: number;
  runs: number;
  average: number;
}

export interface FlowTokenStats {
  rows: FlowTokenRow[];
  total: number;
  since: string;
}

export function flowTokenStats(
  snapshot: FlowMetricsSnapshot | null,
  flows: readonly FlowDefinition[],
  rangeDays: number,
  today: Date = new Date(),
): FlowTokenStats {
  if (!snapshot) return { rows: [], total: 0, since: '' };
  const first = new Date(today);
  first.setDate(first.getDate() - (rangeDays - 1));
  const from = toIsoDate(first);
  const to = toIsoDate(today);
  const days = Object.entries(snapshot.daily).filter(([date]) => date >= from && date <= to);

  const rows: FlowTokenRow[] = [];
  for (const { id, name } of flows) {
    let total = 0;
    let runs = 0;
    for (const [, day] of days) {
      const spent = day[id]?.tokens;
      if (!spent) continue;
      total += spent.input + spent.output;
      runs += spent.runs;
    }
    if (total > 0) rows.push({ flowId: id, name, total, runs, average: Math.round(total / runs) });
  }
  rows.sort((a, b) => b.total - a.total);

  const { since, tokensSince } = snapshot;
  return {
    rows,
    total: rows.reduce((sum, row) => sum + row.total, 0),
    since: tokensSince > from && tokensSince > since ? tokensSince : '',
  };
}
