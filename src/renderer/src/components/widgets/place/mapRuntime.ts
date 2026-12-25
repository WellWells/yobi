import type { Map as MapLibre, StyleSpecification } from 'maplibre-gl';
import { MAP_ZOOM, placeZoom, type PlaceView, type PlaceWidget } from '../../../../../shared/widgets/place';

export type MapTone = 'light' | 'dark';
export type MapCamera = NonNullable<PlaceView['c']>;

const TILES = 'https://tiles.openfreemap.org';
const STYLES: Record<MapTone, string> = { light: `${TILES}/styles/liberty`, dark: `${TILES}/styles/fiord` };
const STYLE_TIMEOUT_MS = 12_000;
const PIN = 'yobi-place';

const NAMES: Record<string, string[]> = { 'zh-TW': ['name:zh-Hant', 'name:zh'], 'zh-CN': ['name:zh-Hans', 'name:zh'] };

type Layer = StyleSpecification['layers'][number];

function named(layer: Layer, keys: string[]): Layer {
  if (layer.type !== 'symbol' || !JSON.stringify(layer.layout?.['text-field'] ?? '').includes('name')) return layer;
  return { ...layer, layout: { ...layer.layout, 'text-field': ['coalesce', ...keys.map((key) => ['get', key]), ['get', 'name']] } } as unknown as Layer;
}

export function placeStyle(style: StyleSpecification, at: [lat: number, lng: number], locale: string): StyleSpecification {
  const keys = NAMES[locale] ?? [`name:${locale.split('-')[0]}`, 'name:latin'];
  return {
    ...style,
    sources: { ...style.sources, [PIN]: { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [at[1], at[0]] } } } },
    layers: [
      ...style.layers.map((layer) => named(layer, keys)),
      { id: `${PIN}-halo`, type: 'circle', source: PIN, paint: { 'circle-radius': 18, 'circle-color': '#d93025', 'circle-opacity': 0.22 } },
      { id: PIN, type: 'circle', source: PIN, paint: { 'circle-radius': 8, 'circle-color': '#d93025', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 3 } },
    ],
  };
}

const styles = new Map<string, Promise<StyleSpecification>>();

function styleOf(tone: MapTone): Promise<StyleSpecification> {
  const url = STYLES[tone];
  const held = styles.get(url);
  if (held) return held;
  const read = fetch(url, { signal: AbortSignal.timeout(STYLE_TIMEOUT_MS) }).then((res) => {
    if (!res.ok) throw new Error(`the map style answered HTTP ${res.status}`);
    return res.json() as Promise<StyleSpecification>;
  });
  styles.set(url, read);
  read.catch(() => styles.delete(url));
  return read;
}

export const openingCamera = (widget: Pick<PlaceWidget, 'at' | 'extent'>): MapCamera => [widget.at?.[0] ?? 0, widget.at?.[1] ?? 0, placeZoom(widget)];

export interface PlaceMapOptions {
  container: HTMLElement;
  at: [lat: number, lng: number];
  camera: MapCamera;
  tone: MapTone;
  locale: string;
  words?: { name: string; keys: string; windows: string; mac: string; touch: string };
}

export async function createPlaceMap({ container, at, camera: [lat, lng, zoom], tone, locale, words }: PlaceMapOptions): Promise<MapLibre> {
  const [{ MapLibre: Draw }, style] = await Promise.all([import('./mapBundle'), styleOf(tone)]);
  const map = new Draw({
    container,
    style: placeStyle(style, at, locale),
    center: [lng, lat],
    zoom,
    minZoom: MAP_ZOOM.min,
    maxZoom: MAP_ZOOM.max,
    attributionControl: false,
    interactive: words !== undefined,
    scrollZoom: false,
    cooperativeGestures: words !== undefined,
    boxZoom: false,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    ...(words ? {
      locale: {
        'Map.Title': `${words.name} ${words.keys}`,
        'CooperativeGesturesHandler.WindowsHelpText': words.windows,
        'CooperativeGesturesHandler.MacHelpText': words.mac,
        'CooperativeGesturesHandler.MobileHelpText': words.touch,
      },
    } : { fadeDuration: 0, pixelRatio: 2, canvasContextAttributes: { preserveDrawingBuffer: true } }),
  });
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();
  return map;
}

const PICTURE = { width: 560, height: 360 } as const;
const PICTURE_TIMEOUT_MS = 12_000;

const drawing = new Map<string, Promise<string | null>>();
const drawn = new Map<string, string>();
const PICTURES_KEPT = 12;
const DRAWN_AT_ONCE = 2;
const turns: Promise<unknown>[] = Array.from({ length: DRAWN_AT_ONCE }, () => Promise.resolve());
let nextTurn = 0;

export interface MapPicture { at: [lat: number, lng: number]; camera: MapCamera; tone: MapTone; locale: string }
const pictureKey = (picture: MapPicture): string => JSON.stringify(picture);

export const heldMapPicture = (picture: MapPicture): string | undefined => drawn.get(pictureKey(picture));

async function draw(picture: MapPicture): Promise<string | null> {
  const container = document.createElement('div');
  Object.assign(container.style, { position: 'fixed', left: '-10000px', top: '0', width: `${PICTURE.width}px`, height: `${PICTURE.height}px` });
  container.setAttribute('aria-hidden', 'true');
  document.body.append(container);
  let map: MapLibre | null = null;
  try {
    map = await createPlaceMap({ container, ...picture });
    const still = map;
    const whole = await new Promise<boolean>((resolve) => {
      const late = setTimeout(() => resolve(false), PICTURE_TIMEOUT_MS);
      still.once('idle', () => { clearTimeout(late); resolve(still.areTilesLoaded()); });
    });
    return whole ? still.getCanvas().toDataURL('image/jpeg', 0.9) : null;
  } catch {
    return null;
  } finally {
    map?.remove();
    container.remove();
  }
}

export function mapPicture(picture: MapPicture): Promise<string | null> {
  const key = pictureKey(picture);
  const held = drawn.get(key);
  if (held) return Promise.resolve(held);
  const started = drawing.get(key);
  if (started) return started;
  const turn = nextTurn++ % DRAWN_AT_ONCE;
  const read = turns[turn].then(() => draw(picture)).then((url) => {
    drawing.delete(key);
    if (url) drawn.set(key, url);
    return url;
  });
  turns[turn] = read;
  drawing.set(key, read);
  return read;
}

export function dropOldMapPictures(): void {
  for (const oldest of drawn.keys()) {
    if (drawn.size <= PICTURES_KEPT) return;
    drawn.delete(oldest);
  }
}
