/**
 * A Maps place's own photos, read from the JSON the place page itself fetches
 * (`/maps/preview/place`): the header cover, the photo tiles and the photos of the reviews shown.
 * Picked by the JSON's shape only, never by the page's words (its labels follow the language).
 */

import { MAPS_PHOTO_COUNT_MAX } from '../shared/types';

/** Telegram's album limit, and as many as a chat turn shows of one place (the setting's top). */
export const PLACE_PHOTOS_MAX = MAPS_PHOTO_COUNT_MAX;

/** The longest response the page hands back; a place's is about 70 KB. */
const PREVIEW_MAX_CHARS = 4_000_000;

/**
 * Runs in the place page: fetches the place JSON the page already asked for (its URL is in the
 * resource timings) once more and hands back its text, or null. No cookies go with it.
 */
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
/** A video's stream URLs (`=m18`, `=m22`, `=mm,dash`, `=mm,hls…`) sit in its item beside the still. */
const VIDEO_STREAM = /=m\d|=mm[,=]/;
/** The size the page asked for, as `=w408-h306-k-no`. */
const DISPLAY_SIZE = /=w(\d+)-h(\d+)/;

/** A photo's address without its size suffix, or null for anything that is not a place photo. */
export function placePhotoBase(url: string): string | null {
  if (!PHOTO_HOST.test(url)) return null;
  const base = url.replace(/=[^=/]*$/, '');
  const segments = base.replace(PHOTO_HOST, '').split(/[/?#]/).filter(Boolean);
  // Avatars live under /a/ and /a-/; the old kind is a five-segment path ending in photo.jpg.
  if (segments.length === 0 || segments.length > 2 || segments[0] === 'a' || segments[0] === 'a-') return null;
  return base;
}

/** The photo at a size: `s0` is the original upload, `sN` caps the longer side at N pixels. */
export function placePhotoUrl(base: string, longSide = 0): string {
  return `${base}=s${Math.max(0, Math.round(longSide))}`;
}

function hasVideoStream(node: unknown): boolean {
  if (typeof node === 'string') return VIDEO_STREAM.test(node);
  return Array.isArray(node) && node.some(hasVideoStream);
}

interface Candidate {
  base: string;
  /** Pixels the page drew it at; the header cover is the largest. */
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

/**
 * Up to `PLACE_PHOTOS_MAX` photo addresses (no size suffix) from the place JSON's text: the one
 * the page shows largest (its cover) first, the rest in the JSON's order, each once. Videos and
 * avatars are left out; anything unreadable gives `[]`.
 */
export function placePhotosFromPreview(raw: string | null | undefined): string[] {
  if (!raw) return [];
  let json: unknown;
  try {
    json = JSON.parse(raw.replace(/^\)\]\}'\s*/, ''));
  } catch {
    return [];
  }
  const found: Candidate[] = [];
  collect(json, found);
  const cover = found.reduce<Candidate | null>((best, c) => (c.shown > (best?.shown ?? 0) ? c : best), null);
  const ordered = cover ? [cover.base, ...found.map((c) => c.base)] : found.map((c) => c.base);
  return [...new Set(ordered)].slice(0, PLACE_PHOTOS_MAX);
}
