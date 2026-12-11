import { MAPS_PHOTO_COUNT_MAX } from '../shared/types';

export const PLACE_PHOTOS_MAX = MAPS_PHOTO_COUNT_MAX;

const PREVIEW_MAX_CHARS = 4_000_000;

export const PLACE_PREVIEW_SCRIPT = `(async () => {
  try {
    const entry = performance.getEntriesByType('resource').map((e) => e.name)
      .find((name) => name.indexOf('/maps/preview/place?') >= 0);
    if (!entry) return null;
    const res = await fetch(entry, { credentials: 'omit' });
    if (!res.ok) return null;
    const text = await res.text();
    return text.length > ${PREVIEW_MAX_CHARS} ? null : text;
  } catch (e) {
    return null;
  }
})()`;

const PHOTO_HOST = /^https:\/\/lh\d+\.(?:googleusercontent|ggpht)\.com\//;
const VIDEO_STREAM = /=m\d|=mm[,=]/;
const DISPLAY_SIZE = /=w(\d+)-h(\d+)/;

export function placePhotoBase(url: string): string | null {
  if (!PHOTO_HOST.test(url)) return null;
  const base = url.replace(/=[^=/]*$/, '');
  const segments = base.replace(PHOTO_HOST, '').split(/[/?#]/).filter(Boolean);
  if (segments.length === 0 || segments.length > 2 || segments[0] === 'a' || segments[0] === 'a-') return null;
  return base;
}

export function placePhotoUrl(base: string, longSide = 0): string {
  return `${base}=s${Math.max(0, Math.round(longSide))}`;
}

function hasVideoStream(node: unknown): boolean {
  if (typeof node === 'string') return VIDEO_STREAM.test(node);
  return Array.isArray(node) && node.some(hasVideoStream);
}

interface Candidate {
  base: string;
  shown: number;
}

function collect(node: unknown, found: Candidate[]): void {
  if (!Array.isArray(node)) return;
  const still: unknown = Array.isArray(node[6]) ? node[6][0] : undefined;
  if (typeof still === 'string' && !hasVideoStream(node)) {
    const base = placePhotoBase(still);
    const size = DISPLAY_SIZE.exec(still);
    if (base) found.push({ base, shown: size ? Number(size[1]) * Number(size[2]) : 0 });
  }
  for (const child of node) collect(child, found);
}

export function placePhotosFromPreview(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    return placePhotosIn(JSON.parse(raw.replace(/^\)\]\}'\s*/, '')));
  } catch {
    return [];
  }
}

export function placePhotosIn(json: unknown): string[] {
  const found: Candidate[] = [];
  collect(json, found);
  const cover = found.reduce<Candidate | null>((best, c) => (c.shown > (best?.shown ?? 0) ? c : best), null);
  const ordered = cover ? [cover.base, ...found.map((c) => c.base)] : found.map((c) => c.base);
  return [...new Set(ordered)].slice(0, PLACE_PHOTOS_MAX);
}
