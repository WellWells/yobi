import { isAppleMapsUrl, type PlaceAction } from '../../shared/placeLine';
import type { PlaceCard } from '../../shared/types';
import type { PlaceDay, PlaceWidget } from '../../shared/widgets/place';
import { escapePostMarkdown } from '../../shared/xMedia';
import { fetchApplePlace, type ApplePlace } from '../appleMaps';
import { t } from '../i18n';
import { placePhotoUrl } from '../mapPlacePhotos';
import { shownPhotos } from '../mapUrlPrompt';
import { mapsService } from './mapsConnection';
import type { ShownPlace } from './mapsService';
import type { TodaysHours } from './placeNode';
import { appleWidget, googleWidget } from './placeWidget';
import { askerLocale } from '../askerLanguage';

type Strings = Record<string, string>;

const BUTTON_LINK_MAX = 200;
const CHAT_PHOTO_SIDE = 1_024;
const DAY_MINUTES = 1_440;

export function chatPhotoUrl(base: string): string {
  return `${placePhotoUrl(base, CHAT_PHOTO_SIDE)}-rj`;
}

export function placeHeading(name: string): string {
  return `**${escapePostMarkdown(name)}**`;
}

function link(label: string, url: string): string {
  return `[${label}](${url.replace(/\(/g, '%28').replace(/\)/g, '%29')})`;
}

function clock(minutes: number): string {
  const time = minutes % DAY_MINUTES;
  return `${String(Math.floor(time / 60)).padStart(2, '0')}:${String(time % 60).padStart(2, '0')}`;
}

function hoursLine(today: TodaysHours | null, strings: Strings): string {
  if (!today) return '';
  if (today.slots.length === 0) return t(strings, 'placeCard.closedToday');
  if (today.slots.some(({ from, to }) => to - from >= DAY_MINUTES)) return t(strings, 'placeCard.open24');
  const separator = /^(?:zh|ja)\b/i.test(askerLocale()) ? '、' : ', ';
  return t(strings, 'placeCard.today', { hours: today.slots.map(({ from, to }) => `${clock(from)}–${clock(to)}`).join(separator) });
}

function ratingLine(rating: number | null, reviews: number | null, strings: Strings): string {
  if (rating === null) return '';
  return t(strings, 'placeCard.rating', { rating: rating.toFixed(1), count: (reviews ?? 0).toLocaleString(askerLocale()) });
}

interface Facts {
  name: string;
  rating: string;
  hours: string;
  address: string;
  phone: string;
  website: string;
  map: string;
}

function cardText(facts: Facts, strings: Strings): string {
  const ways = [
    escapePostMarkdown(facts.phone),
    /^https?:\/\//i.test(facts.website) ? link(t(strings, 'placeCard.website'), facts.website) : '',
    facts.map,
  ].filter(Boolean).join(' · ');
  return [placeHeading(facts.name), facts.rating, facts.hours, escapePostMarkdown(facts.address), ways].filter(Boolean).join('\n');
}

export interface PlaceRead {
  card: PlaceCard;
  widget: PlaceWidget;
  photos: string[];
}

function googleCard(typed: string, { place, today, photos }: ShownPlace, strings: Strings): PlaceCard {
  const shown = shownPhotos(photos);
  const actions: PlaceAction[] = [
    ...(place.rating !== null || place.reviews ? ['analyze' as const] : []),
    ...(shown.length > 1 ? ['photos' as const] : []),
  ];
  return {
    link: typed.length <= BUTTON_LINK_MAX ? typed : place.link,
    title: place.name,
    text: cardText({
      name: place.name,
      rating: ratingLine(place.rating, place.reviews, strings),
      hours: place.permanentlyClosed ? t(strings, 'placeCard.permanentlyClosed') : hoursLine(today, strings),
      address: place.address,
      phone: place.phone,
      website: place.website,
      map: link(t(strings, 'placeCard.google'), place.link),
    }, strings),
    ...(shown.length > 0 ? { cover: chatPhotoUrl(shown[0]) } : {}),
    actions,
  };
}

function appleToday(place: ApplePlace): TodaysHours | null {
  const { hours, coordinate } = place;
  const day = coordinate
    ? new Date(Date.now() + (coordinate.lng / 15) * 3_600_000).getUTCDay()
    : new Date().getDay();
  const line = hours[(day + 6) % 7];
  return line ? { slots: appleSlots(line) } : null;
}

function appleSlots(line: string): TodaysHours['slots'] {
  if (line.endsWith('open 24 hours')) return [{ from: 0, to: DAY_MINUTES }];
  return [...line.matchAll(/(\d{2}):(\d{2})–(\d{2}):(\d{2})/g)].map(([, ...parts]) => {
    const [fromHour, fromMinute, toHour, toMinute] = parts.map(Number);
    const [from, to] = [fromHour * 60 + fromMinute, toHour * 60 + toMinute];
    return { from, to: to <= from ? to + DAY_MINUTES : to };
  });
}

function appleCard(typed: string, place: ApplePlace, strings: Strings): PlaceCard {
  const name = place.name || place.address;
  return {
    link: typed.length <= BUTTON_LINK_MAX ? typed : place.placeUrl,
    title: name,
    text: cardText({
      name,
      rating: '',
      hours: hoursLine(appleToday(place), strings),
      address: place.name ? place.address : '',
      phone: place.phone,
      website: place.website,
      map: link(t(strings, 'placeCard.apple'), place.placeUrl),
    }, strings),
    actions: ['analyze'],
  };
}

export async function readPlaceCard(url: string, strings: Strings, signal?: AbortSignal): Promise<PlaceRead | null> {
  if (isAppleMapsUrl(url)) {
    const place = await fetchApplePlace(url, askerLocale(), signal);
    const card = appleCard(url, place, strings);
    const days = place.hours.slice(0, 7).map((line, i): PlaceDay => ({ w: i + 1, s: appleSlots(line).map(({ from, to }) => [from, to]) }));
    return { card, widget: appleWidget(place, card.text, days), photos: [] };
  }
  const shown = await mapsService().shown(url, signal);
  if (!shown) return null;
  const card = googleCard(url, shown, strings);
  return { card, widget: googleWidget(shown, card.text), photos: shownPhotos(shown.photos) };
}
