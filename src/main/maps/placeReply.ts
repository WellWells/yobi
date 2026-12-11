import { isAppleMapsUrl, placeLineOf, type TurnPlace } from '../../shared/placeLine';
import { DEFAULT_LINK_ANALYSIS, type PlaceCard } from '../../shared/types';
import { config } from '../config';
import { sendLog } from '../helpers';
import { t } from '../i18n';
import { mapsLinksRecognized } from '../linkRecognition';
import { downloadPlacePhotos } from '../mapPhotoDownload';
import { mapsService } from './mapsConnection';
import { chatPhotoUrl, placeHeading, readPlaceCard } from './placeCard';

export interface PlacePhotos {
  kind: 'photos';
  title: string;
  text: string;
  files: string[];
  urls: string[];
}

export type PlaceReply = { kind: 'card'; card: PlaceCard } | PlacePhotos;

const READ_TIMEOUT_MS = 15_000;

async function tryRead<T>(read: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T | null> {
  const timeout = AbortSignal.timeout(READ_TIMEOUT_MS);
  try {
    return await read(signal ? AbortSignal.any([signal, timeout]) : timeout);
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`🗺️ Place not read: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

async function readPhotos(link: string, strings: Record<string, string>, signal?: AbortSignal): Promise<PlacePhotos> {
  const prefs = { ...DEFAULT_LINK_ANALYSIS, ...config.linkAnalysis };
  const shown = await tryRead((within) => mapsService().shown(link, within), signal);
  const bases = shown?.photos.slice(0, prefs.mapsPhotoCount) ?? [];
  const files = bases.length > 0 ? await downloadPlacePhotos(bases, { hd: prefs.mapsPhotosHd }) : [];
  signal?.throwIfAborted();
  const unavailable = t(strings, 'placeCard.photosUnavailable');
  if (!shown || files.length === 0) return { kind: 'photos', title: shown?.place.name ?? '', text: unavailable, files: [], urls: [] };
  return { kind: 'photos', title: shown.place.name, text: placeHeading(shown.place.name), files, urls: bases.map(chatPhotoUrl) };
}

export interface PlaceTurn {
  title: string;
  answer: string;
  source: string;
  place?: TurnPlace;
}

export function placeTurnOf(reply: PlaceReply, strings: Record<string, string>): PlaceTurn {
  if (reply.kind === 'photos') return { title: reply.title, answer: reply.text, source: t(strings, 'placeCard.google') };
  const { link, title, text, actions } = reply.card;
  return {
    title,
    answer: text,
    source: t(strings, isAppleMapsUrl(link) ? 'placeCard.apple' : 'placeCard.google'),
    ...(actions.length > 0 ? { place: { u: link, a: actions } } : {}),
  };
}

export async function placeTurnMedia(reply: PlaceReply): Promise<string[]> {
  if (reply.kind === 'photos') return reply.files;
  return reply.card.cover ? downloadPlacePhotos([reply.card.cover]) : [];
}

export async function placeReplyTo(text: string, strings: Record<string, string>, signal?: AbortSignal): Promise<PlaceReply | null> {
  const place = mapsLinksRecognized() ? placeLineOf(text) : null;
  if (!place || place.action === 'analyze') return null;
  if (place.action === 'photos') return readPhotos(place.link, strings, signal);
  const card = await tryRead((within) => readPlaceCard(place.link, strings, within), signal);
  return card && { kind: 'card', card };
}
