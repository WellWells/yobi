export interface PlaceFacts {
  address: string;
  phone: string;
  website: string;
  hours: string[];
}

const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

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

function slotText(slot: unknown): string {
  const span = at(slot, 1);
  const from = clock(at(span, 0));
  const to = clock(at(span, 1));
  if (from && to) return from === '00:00' && to === '24:00' ? 'open 24 hours' : `${from}–${to}`;
  return text(at(slot, 0), 60);
}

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
