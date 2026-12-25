import React from 'react';
import ReactDOM from 'react-dom/client';
import type { MarkdownCaptureRequest } from '../../shared/types';
import { captureMarkdownSources } from '../../shared/captureSources';
import type { PlaceView } from '../../shared/widgets/place';
import { CapturePage } from './CapturePage';
import { mapOf } from './components/capture/PlacePrint';
import { mapPicture } from './components/widgets/place/mapRuntime';
import './styles/capture.css';
import './styles/captureCard.css';
import { loadShiki } from './utils/shikiPlugins';
import { loadKatex } from './utils/katexRuntime';
import { prerenderMermaid, whenMermaidIdle } from './utils/mermaidRuntime';
import { captureContentTheme } from './utils/forcedCodeTheme';

declare global {
  interface Window {
    renderCaptureCard?: (request: MarkdownCaptureRequest) => Promise<{ logicalHeight: number }>;
  }
}

const rootElement = document.getElementById('capture-root');
if (!rootElement) {
  throw new Error('capture root element not found');
}
const root = ReactDOM.createRoot(rootElement);

const IDLE_BARRIER_MS = 3_000;

function nextFrame(): Promise<void> {
  return new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

async function waitForRenderedLayout(): Promise<void> {
  if (document.fonts?.ready) {
    await document.fonts.ready;
  }
  for (let i = 0; i < 3; i++) {
    await nextFrame();
  }
  await whenMermaidIdle(IDLE_BARRIER_MS);
  for (let i = 0; i < 3; i++) {
    await nextFrame();
  }
  await new Promise<void>((resolve) => window.setTimeout(resolve, 50));
}

const MAPS_TIMEOUT_MS = 15_000;

async function drawPlaceMaps({ payload, options, markdownLabels }: MarkdownCaptureRequest): Promise<void> {
  const shown = (payload.turns ?? []).flatMap((turn) => turn.charts ?? []);
  const maps = Promise.all(shown.map(async (item) => {
    if (!markdownLabels || !('widget' in item) || item.widget.k !== 'place') return;
    const picture = mapOf(item.widget, item.view as PlaceView, options.cardTheme, markdownLabels.place);
    if (picture) await mapPicture(picture);
  }));
  await Promise.race([maps, new Promise((resolve) => setTimeout(resolve, MAPS_TIMEOUT_MS))]);
}

window.renderCaptureCard = async (request) => {
  await Promise.all([loadShiki(), loadKatex()]);
  await Promise.all([
    prerenderMermaid(captureMarkdownSources(request), captureContentTheme(request.options.cardTheme)),
    drawPlaceMaps(request),
  ]);
  root.render(
    <React.StrictMode>
      <CapturePage request={request} />
    </React.StrictMode>,
  );
  await waitForRenderedLayout();
  await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)));
  const logicalRoot = document.getElementById('capture-logical-root');
  const captureScene = logicalRoot?.querySelector('.capture-scene') as HTMLElement | null;
  const measuredHeight =
    captureScene?.getBoundingClientRect().height ??
    logicalRoot?.scrollHeight ??
    document.documentElement.scrollHeight;
  return { logicalHeight: measuredHeight };
};
