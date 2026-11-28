import { htmlText } from './readerPage';

/**
 * What the store's own `api/appdetails` says of a game: the facts a buyer looks for (price and any
 * discount, release date, who made it, the genres, which languages have text or voice) and the
 * publisher's own description, which is where the game's selling points are. The store page draws
 * none of this in a form a reader can tell apart from its menus, and the review widget has none.
 */
const ABOUT_MAX_CHARS = 3_000;

export interface SteamDetails {
  name: string;
  pitch: string;
  lines: readonly string[];
  about: string;
}

function names(list: unknown, key = 'description'): string[] {
  return Array.isArray(list) ? list.map((item) => (typeof item === 'string' ? item : (item as Record<string, unknown>)?.[key])).filter((name): name is string => typeof name === 'string' && name.trim().length > 0) : [];
}

function priceOf(data: Record<string, unknown>): string {
  if (data.is_free === true) return 'free to play';
  const price = (data.price_overview ?? {}) as Record<string, unknown>;
  const final = typeof price.final_formatted === 'string' ? price.final_formatted : '';
  if (!final) return '';
  const off = Number(price.discount_percent);
  return off > 0 && typeof price.initial_formatted === 'string' ? `${final} (${off}% off, was ${price.initial_formatted})` : final;
}

function releaseOf(data: Record<string, unknown>): string {
  const release = (data.release_date ?? {}) as Record<string, unknown>;
  const date = typeof release.date === 'string' ? release.date.trim() : '';
  return release.coming_soon === true ? `${date || 'not yet'} (coming soon)` : date;
}

function platformsOf(data: Record<string, unknown>): string {
  const platforms = (data.platforms ?? {}) as Record<string, unknown>;
  return [['windows', 'Windows'], ['mac', 'macOS'], ['linux', 'Linux']].filter(([key]) => platforms[key] === true).map(([, name]) => name).join(', ');
}

/** The store's language list, its starred full-audio languages and footnote kept as written. */
function languagesOf(data: Record<string, unknown>): string {
  return typeof data.supported_languages === 'string' ? htmlText(data.supported_languages.replace(/<br\s*\/?>/gi, ' — ')).replace(/\s+/g, ' ').trim() : '';
}

function metacriticOf(data: Record<string, unknown>): string {
  const score = Number((data.metacritic as Record<string, unknown> | undefined)?.score);
  return Number.isFinite(score) && score > 0 ? String(score) : '';
}

function aboutOf(data: Record<string, unknown>): string {
  const html = typeof data.about_the_game === 'string' ? data.about_the_game : '';
  const text = html ? htmlText(html).replace(/\n{3,}/g, '\n\n').trim() : '';
  return text.length > ABOUT_MAX_CHARS ? `${text.slice(0, ABOUT_MAX_CHARS)}…` : text;
}

/** The labelled lines for a model: only those the answer has. */
function factLines(data: Record<string, unknown>): string[] {
  const achievements = Number((data.achievements as Record<string, unknown> | undefined)?.total);
  const dlc = Array.isArray(data.dlc) ? data.dlc.length : 0;
  const rows: Array<[string, string]> = [
    ['Price', priceOf(data)],
    ['Release date', releaseOf(data)],
    ['Developer', names(data.developers).join(', ')],
    ['Publisher', names(data.publishers).join(', ')],
    ['Genres', names(data.genres).join(', ')],
    ['Features', names(data.categories).join(', ')],
    ['Platforms', platformsOf(data)],
    ['Languages', languagesOf(data)],
    ['Metacritic', metacriticOf(data)],
    ['Achievements', Number.isFinite(achievements) && achievements > 0 ? String(achievements) : ''],
    ['DLC', dlc > 0 ? String(dlc) : ''],
    ['Content', typeof (data.content_descriptors as Record<string, unknown> | undefined)?.notes === 'string' ? String((data.content_descriptors as Record<string, unknown>).notes).replace(/\s+/g, ' ').trim() : ''],
  ];
  return rows.filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`);
}

/** What `api/appdetails?appids=<id>` answered of the game; null for anything else (a failure, a changed shape). */
export function steamDetailsOf(body: string): SteamDetails | null {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(body) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const entry = Object.values(parsed)[0] as Record<string, unknown> | undefined;
  const data = entry?.success === true ? entry.data as Record<string, unknown> | undefined : undefined;
  if (!data || typeof data.name !== 'string') return null;
  const lines = factLines(data);
  if (lines.length === 0) return null;
  return {
    name: data.name,
    pitch: typeof data.short_description === 'string' ? htmlText(data.short_description).trim() : '',
    lines,
    about: aboutOf(data),
  };
}

/** The store's own details request, its text in `language` (Steam's name for it); the price is the asker's region's. */
export function detailsAddress(appId: string, language: string): string {
  return `https://store.steampowered.com/api/appdetails?${new URLSearchParams({ appids: appId, l: language })}`;
}
