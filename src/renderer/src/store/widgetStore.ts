import { create } from 'zustand';
import { firstShown, widgetKey, widgetsOf, type ShownWidget, type TurnWidget, type WidgetQuery, type WidgetReply } from '../../../shared/widgets/turnWidgets';
import { widgetApi } from '../api/electronApi';

export interface WidgetAsked {
  query: WidgetQuery;
  state: 'reading' | 'none' | 'error';
  far?: true;
  error?: string;
}

interface WidgetState {
  shown: Readonly<Record<string, ShownWidget>>;
  asked: Readonly<Record<string, WidgetAsked>>;
  show: (slot: string, shown: ShownWidget) => void;
  ask: (slot: string, query: WidgetQuery, place?: (widget: TurnWidget) => ShownWidget) => Promise<TurnWidget | null>;
  leave: (slot: string) => void;
}

const latest = new Map<string, number>();

export const useWidgetStore = create<WidgetState>((set) => ({
  shown: {},
  asked: {},
  show: (slot, shown) => set((state) => ({ shown: { ...state.shown, [slot]: shown } })),
  leave: (slot) => {
    latest.set(slot, (latest.get(slot) ?? 0) + 1);
    set(({ asked: { [slot]: _left, ...asked } }) => ({ asked }));
  },
  ask: async (slot, query, place = firstShown) => {
    const turn = (latest.get(slot) ?? 0) + 1;
    latest.set(slot, turn);
    const settle = (asked: WidgetAsked): void => set((state) => ({ asked: { ...state.asked, [slot]: asked } }));
    settle({ query, state: 'reading' });
    const reply = await widgetApi.read(query).catch((): WidgetReply | null => null);
    if (latest.get(slot) !== turn) return null;
    if (!reply?.ok) {
      settle(reply?.none ? { query, state: 'none', ...(reply.far ? { far: true } : {}) } : { query, state: 'error', ...(reply?.error ? { error: reply.error } : {}) });
      return null;
    }
    set(({ shown, asked: { [slot]: _done, ...asked } }) => ({ shown: { ...shown, [slot]: place(reply.widget) }, asked }));
    return reply.widget;
  },
}));

export const widgetSlot = (answeredAt: string | undefined, widget: TurnWidget): string => `${answeredAt ?? ''}\u0000${widgetKey(widget)}`;

export function widgetsShown(meta: { wg?: unknown; t?: string }, shown: WidgetState['shown']): ShownWidget[] {
  return widgetsOf(meta).map((widget) => shown[widgetSlot(meta.t, widget)] ?? firstShown(widget));
}
