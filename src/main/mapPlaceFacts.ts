/**
 * A Google Maps place's basic info — address, phone, website and the week's opening hours — read
 * from the same place JSON the photos come from (`/maps/preview/place`, see `mapPlacePhotos.ts`).
 * Every field is picked by its position and shape and checked before use; a field that does not
 * look right is left empty rather than guessed. Hours are written from the JSON's hour numbers in
 * 24-hour form, not from the page's (English) words.
 */

export interface PlaceFacts {
  address: string;
  phone: string;
  website: string;
  /** One line per weekday, Monday first ("Tuesday: 11:00–19:00"); empty when Google lists no hours. */
  hours: string[];
}

const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

/** Any map's listing as the lines the report is given; a missing field is left out. */
export function listingLines(listing: Partial<PlaceFacts> & { name?: string; category?: string }): string[] {
  const fields: [string, string | undefined][] = [
    ['Name', listing.name],
    ['Category', listing.category],
    ['Address', listing.address],
    ['Phone', listing.phone],
    ['Website', listing.website],
  ];
  const lines = fields.filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`);
  const hours = listing.hours ?? [];
  return hours.length > 0 ? [...lines, 'Opening hours:', ...hours.map((line) => `  ${line}`)] : lines;
}

function text(value: unknown, max = 400): string {
  return typeof value === 'string' && value.trim().length <= max ? value.trim() : '';
}

function at(node: unknown, ...path: number[]): unknown {
  let current = node;
  for (const index of path) {
    if (!Array.isArray(current)) return undefined;
    current = current[index];
  }
  return current;
}

function clock(time: unknown): string | null {
  if (!Array.isArray(time) || typeof time[0] !== 'number') return null;
  const minutes = typeof time[1] === 'number' ? time[1] : 0;
  return `${String(time[0]).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/** One slot of a day: `["11 AM–7 PM", [[11], [19]]]`, or `["Closed"]` with no numbers. */
function slotText(slot: unknown): string {
  const span = at(slot, 1);
  const from = clock(at(span, 0));
  const to = clock(at(span, 1));
  if (from && to) return from === '00:00' && to === '24:00' ? 'open 24 hours' : `${from}–${to}`;
  return text(at(slot, 0), 60);
}

/**
 * The next seven days as the place JSON lists them: `[name, weekday (1 = Monday … 7 = Sunday),
 * date, slots, …]`. Ordered Monday first by the weekday number, not by the site's day names.
 */
export function googleWeeklyHours(days: unknown): string[] {
  if (!Array.isArray(days)) return [];
  const byWeekday = new Map<number, string>();
  for (const day of days) {
    const weekday = at(day, 1);
    const slots = at(day, 3);
    if (typeof weekday !== 'number' || weekday < 1 || weekday > 7 || !Array.isArray(slots)) continue;
    const spans = slots.map(slotText).filter(Boolean);
    if (spans.length > 0 && !byWeekday.has(weekday)) byWeekday.set(weekday, spans.join(', '));
  }
  if (byWeekday.size === 0) return [];
  return WEEKDAY_NAMES.flatMap((name, i) => {
    const spans = byWeekday.get(i + 1);
    return spans ? [`${name}: ${spans}`] : [];
  });
}

function website(entry: unknown): string {
  const url = text(at(entry, 0), 2_000);
  return /^https?:\/\//i.test(url) ? url : '';
}

/**
 * The basic info in the place JSON's text, or null when there is none. The address in the
 * place's own language (`[149]`) comes first, the English one the page was loaded in after it.
 */
export function placeFactsFromPreview(raw: string | null | undefined): PlaceFacts | null {
  if (!raw) return null;
  let place: unknown;
  try {
    place = at(JSON.parse(raw.replace(/^\)\]\}'\s*/, '')), 6);
  } catch {
    return null;
  }
  if (!Array.isArray(place)) return null;
  const facts: PlaceFacts = {
    address: text(at(place, 149)) || text(at(place, 39)),
    phone: text(at(place, 178, 0, 0), 60),
    website: website(at(place, 7)),
    hours: googleWeeklyHours(at(place, 203, 0)),
  };
  return facts.address || facts.phone || facts.website || facts.hours.length > 0 ? facts : null;
}
