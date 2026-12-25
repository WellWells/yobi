import { useEffect, useRef } from 'react';
import { watchEdgeBack } from '../utils/edgeBack';
import { isIosWebClient, isWebClient } from '../utils/webClient';

interface Layer {
  close: () => void;
  stepped: boolean;
  ownSwipe: boolean;
}

const layers: Layer[] = [];
let moving = false;
let watching = false;

function stepsHere(): number {
  const steps = (history.state as { layers?: unknown } | null)?.layers;
  return typeof steps === 'number' ? steps : 0;
}

function settle(): void {
  if (moving || isIosWebClient()) return;
  const steps = stepsHere();
  if (layers.length < steps) {
    moving = true;
    history.go(layers.length - steps);
    return;
  }
  for (let next = steps + 1; next <= layers.length; next += 1) history.pushState({ layers: next }, '');
  for (const layer of layers) layer.stepped = true;
}

function moved(): void {
  moving = false;
  const steps = stepsHere();
  while (layers.length > steps && layers[layers.length - 1].stepped) layers.pop()?.close();
  settle();
}

function watch(): void {
  if (watching) return;
  watching = true;
  if (!isIosWebClient()) {
    window.addEventListener('popstate', moved);
    return;
  }
  watchEdgeBack(() => {
    const top = layers.at(-1);
    return top ? { back: top.ownSwipe ? null : top.close } : null;
  });
}

export function useBackCloses(opened: boolean, onClose: () => void, { ownSwipe = false }: { ownSwipe?: boolean } = {}): void {
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    if (!opened || !isWebClient()) return undefined;
    watch();
    const layer: Layer = { close: () => close.current(), stepped: false, ownSwipe };
    layers.push(layer);
    queueMicrotask(settle);
    return () => {
      const at = layers.indexOf(layer);
      if (at < 0) return;
      layers.splice(at, 1);
      queueMicrotask(settle);
    };
  }, [opened, ownSwipe]);
}
