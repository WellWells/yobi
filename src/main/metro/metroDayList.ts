import type { TimetableFare, TimetableGap, TimetableOperator, TimetableRow, TimetableWidget } from '../../shared/widgets/timetable';
import { addDays, DAY_MINUTES } from '../rail/railTime';
import { legConcessions } from './metroConcessions';
import { stationNode } from './metroTypes';
import type { LegQuote, MetroDeps, MetroServiceDay, MetroStation, NetworkSource } from './metroTypes';

export interface MetroDay {
  source: NetworkSource;
  from: MetroStation;
  to: MetroStation;
  date: string;
  readAt: number;
  opensAt?: number;
  quote?: LegQuote;
}

function fareOf({ network, fare, tickets }: LegQuote): TimetableFare | null {
  if (fare === undefined) return null;
  const { elderlyCard, childCard } = legConcessions(network, tickets);
  return { a: fare, ...(elderlyCard !== undefined && elderlyCard === childCard ? { h: elderlyCard } : {}) };
}

export async function listMetroDay(day: MetroDay, deps: MetroDeps): Promise<TimetableWidget | null> {
  const { source, from, to, date } = day;
  const operator = source.network as TimetableOperator;
  const read = async (on: string): Promise<MetroServiceDay> => {
    const trains = await source.serviceDay?.(from, to, on, deps);
    if (!trains) throw new Error(`No timetable covers the whole ride from ${from.zh} to ${to.zh}`);
    return trains;
  };
  const [today, lastNight] = await Promise.all([read(date), read(addDays(date, -1)).catch(() => null)]);
  const fare = day.quote ? fareOf(day.quote) : null;
  const rows = [
    ...(lastNight?.trains ?? []).filter((train) => train.minute >= DAY_MINUTES)
      .map((train) => ({ ...train, minute: train.minute - DAY_MINUTES, ...(train.arrive !== undefined ? { arrive: train.arrive - DAY_MINUTES } : {}) })),
    ...today.trains,
  ].sort((a, b) => a.minute - b.minute).map((train): TimetableRow => ({
    o: operator, n: '', y: train.type ?? '', d: train.minute, a: train.arrive ?? null, f: 0, t: 1,
    ...(fare ? { p: 0 } : {}), ...(today.change ? { h: today.change } : {}),
  }));
  if (rows.length === 0) return null;
  const gaps: TimetableGap[] = [
    ...(lastNight ? [] : [{ o: operator, g: 'partial' } as const]),
    ...(today.guess ? [{ o: operator, g: 'guess' } as const] : []),
    ...(fare ? [] : [{ o: operator, g: 'fares' } as const]),
  ];
  return {
    k: 'timetable', v: 1, q: { k: 'timetable', from: [stationNode(from)], to: [stationNode(to)], d: date, m: 'metro' }, n: [from.zh, to.zh], r: day.readAt,
    ...(day.opensAt !== undefined ? { at: day.opensAt } : {}), s: [from.zh, to.zh], e: fare ? [fare] : [], w: rows, ...(gaps.length > 0 ? { g: gaps } : {}),
  };
}
