import { useCallback, useMemo } from 'react';
import { firstShown, type ShownOf, type ShownWidget, type TurnWidget, type WidgetQuery } from '../../../shared/widgets/turnWidgets';
import { useWidgetStore, type WidgetAsked } from '../store/widgetStore';

export interface WidgetProps<W extends TurnWidget> {
  opened: W;
  slot: string;
  t: (key: string) => string;
  onAsk?: (said: string) => void;
}

interface TurnWidgetState<W extends TurnWidget> {
  shown: ShownOf<W>;
  look: (view: ShownOf<W>['view']) => void;
  ask: (query: WidgetQuery, viewOf?: (widget: W) => ShownOf<W>['view']) => Promise<W | null>;
  add: (query: WidgetQuery, into: (read: W, now: ShownOf<W>) => ShownOf<W>) => Promise<ShownOf<W> | null>;
  asked?: WidgetAsked;
}

export function useTurnWidget<W extends TurnWidget>(slot: string, opened: W): TurnWidgetState<W> {
  const kept = useWidgetStore((s) => s.shown[slot]);
  const asked = useWidgetStore((s) => s.asked[slot]);
  const shown = useMemo(() => (kept ?? firstShown(opened)) as ShownOf<W>, [kept, opened]);
  const look = useCallback((view: ShownOf<W>['view']): void => {
    useWidgetStore.getState().show(slot, { widget: shown.widget, view } as ShownOf<W>);
  }, [slot, shown]);
  const ask = useCallback((query: WidgetQuery, viewOf?: (widget: W) => ShownOf<W>['view']): Promise<W | null> => useWidgetStore.getState().ask(
    slot, query, viewOf && ((widget) => ({ widget, view: viewOf(widget as W) }) as unknown as ShownWidget),
  ) as Promise<W | null>, [slot]);
  const add = useCallback(async (query: WidgetQuery, into: (read: W, now: ShownOf<W>) => ShownOf<W>): Promise<ShownOf<W> | null> => {
    let placed: ShownOf<W> | null = null;
    const read = await useWidgetStore.getState().ask(slot, query, (widget) => {
      placed = into(widget as W, (useWidgetStore.getState().shown[slot] ?? firstShown(opened)) as ShownOf<W>);
      return placed as ShownWidget;
    });
    return read && placed;
  }, [slot, opened]);
  return { shown, look, ask, add, asked };
}
