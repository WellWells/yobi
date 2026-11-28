import type { FlowErrorReason, FlowFailHours } from '../../../../../../../shared/flowMetrics';

/** Fewer flows than this failing together is a coincidence more often than one cause. */
const MIN_FLOWS = 3;

/** Reasons that can have one cause outside the flows; a bad script or input is each flow's own. */
const SHARED_REASONS = new Set<FlowErrorReason>(['timeout', 'network', 'http', 'auth', 'blocked']);

export type FailureStatus = 'ongoing' | 'sporadic' | 'recovered';

/** One step's failures of one day. */
export interface StepDayHours {
  flowId: string;
  stepKey: string;
  /** Local midnight of the day. */
  day: Date;
  hours: FlowFailHours | undefined;
}

export interface Incident {
  reason: FlowErrorReason;
  /** Start of the first hour and end of the last one. */
  from: Date;
  to: Date;
  failures: number;
  /** Failures per step, so each step's own row can leave them out. */
  bySteps: Map<string, number>;
  flowIds: string[];
}

interface Cell {
  reason: FlowErrorReason;
  hourStart: Date;
  flows: Set<string>;
  bySteps: Map<string, number>;
}

function add(counts: Map<string, number>, key: string, count: number): void {
  counts.set(key, (counts.get(key) ?? 0) + count);
}

function collectCells(entries: readonly StepDayHours[]): Cell[] {
  const cells = new Map<string, Cell>();
  for (const { flowId, stepKey, day, hours } of entries) {
    for (const [reason, byHour] of Object.entries(hours ?? {}) as [FlowErrorReason, Record<string, number>][]) {
      if (!SHARED_REASONS.has(reason)) continue;
      for (const [hour, count] of Object.entries(byHour)) {
        const hourStart = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Number(hour));
        const key = `${reason}@${hourStart.getTime()}`;
        const cell = cells.get(key) ?? { reason, hourStart, flows: new Set<string>(), bySteps: new Map<string, number>() };
        cell.flows.add(flowId);
        add(cell.bySteps, stepKey, count);
        cells.set(key, cell);
      }
    }
  }
  return [...cells.values()];
}

function nextHour(hour: Date): Date {
  return new Date(hour.getFullYear(), hour.getMonth(), hour.getDate(), hour.getHours() + 1);
}

/**
 * Several flows failing for the same reason in the same hours, as one event. Six feeds timing out
 * 34 times each over one morning is one outage, and listed as six steps it hid the one flow that
 * really kept failing.
 */
export function findIncidents(entries: readonly StepDayHours[]): Incident[] {
  const shared = collectCells(entries)
    .filter((cell) => cell.flows.size >= MIN_FLOWS)
    .sort((a, b) => a.reason.localeCompare(b.reason) || a.hourStart.getTime() - b.hourStart.getTime());

  const incidents: Array<Incident & { flows: Set<string> }> = [];
  for (const cell of shared) {
    const last = incidents.at(-1);
    const continues = last && last.reason === cell.reason && last.to.getTime() === cell.hourStart.getTime();
    const incident = continues ? last : {
      reason: cell.reason,
      from: cell.hourStart,
      to: cell.hourStart,
      failures: 0,
      bySteps: new Map<string, number>(),
      flowIds: [],
      flows: new Set<string>(),
    };
    if (!continues) incidents.push(incident);
    incident.to = nextHour(cell.hourStart);
    for (const flowId of cell.flows) incident.flows.add(flowId);
    for (const [stepKey, count] of cell.bySteps) {
      add(incident.bySteps, stepKey, count);
      incident.failures += count;
    }
  }
  return incidents
    .map(({ flows, ...incident }) => ({ ...incident, flowIds: [...flows] }))
    .sort((a, b) => b.to.getTime() - a.to.getTime());
}

export interface StepDay {
  date: string;
  ok: number;
  failures: number;
}

/** A step that keeps failing on and off counts as a problem for this many days after the last one. */
const SPORADIC_WITHIN_DAYS = 2;
const SPORADIC_MIN_DAYS = 3;

/**
 * Whether a step that failed is still failing. The stamps settle it when both are there; days
 * recorded before `lastOkAt` existed are read from their counts, and null means they cannot tell.
 */
export function failureStatus(
  days: readonly StepDay[],
  lastFailAt: string,
  lastOkAt: string,
  sporadicSince: string,
): FailureStatus | null {
  const failing = days.filter((day) => day.failures > 0);
  if (failing.length === 0) return null;
  const lastFailDay = failing.reduce((max, day) => (day.date > max.date ? day : max));
  const worked = lastOkAt && lastFailAt
    ? lastOkAt > lastFailAt
    : days.some((day) => day.date > lastFailDay.date && day.ok > 0);
  if (!worked) {
    if (!lastOkAt && lastFailDay.ok > 0) return null;
    return 'ongoing';
  }
  const sporadic = failing.length >= SPORADIC_MIN_DAYS && lastFailDay.date >= sporadicSince;
  return sporadic ? 'sporadic' : 'recovered';
}

/** First day whose failures still count as recent. */
export function sporadicCutoff(today: Date): Date {
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() - SPORADIC_WITHIN_DAYS);
}
