export type MoviePlatform = 'imdb' | 'rottenTomatoes' | 'metacritic';

export const MOVIE_PLATFORMS: readonly MoviePlatform[] = ['imdb', 'rottenTomatoes', 'metacritic'];

export const PLATFORM_NAMES: Record<MoviePlatform, string> = {
  imdb: 'IMDb',
  rottenTomatoes: 'Rotten Tomatoes',
  metacritic: 'Metacritic',
};

export interface FigureSpec {
  metric: string;
  pattern: RegExp;
  max: number;
  noun: string;
  percent?: boolean;
}

export interface MovieFigure {
  metric: string;
  value: string;
  max: number;
  count: string;
  noun: string;
  percent: boolean;
}

const COUNT = '(?<count>[\\d,.]+[KM]?\\+?)';

export const PLATFORM_FIGURES: Record<MoviePlatform, readonly FigureSpec[]> = {
  imdb: [
    { metric: 'IMDb rating', pattern: new RegExp(`IMDb RATING\\s*(?<value>\\d{1,2}(?:\\.\\d)?)\\s*/\\s*10\\s*${COUNT}`, 'i'), max: 10, noun: 'ratings' },
  ],
  rottenTomatoes: [
    { metric: 'Tomatometer', pattern: new RegExp(`(?<value>\\d{1,3})%\\s*Tomatometer\\s*${COUNT}\\s*Reviews`, 'i'), max: 100, noun: 'critic reviews', percent: true },
    {
      metric: 'Popcornmeter',
      pattern: new RegExp(`(?<value>\\d{1,3})%\\s*Popcornmeter\\s*${COUNT}\\s*(?<noun>(?:Verified\\s+)?Ratings)`, 'i'),
      max: 100,
      noun: 'ratings',
      percent: true,
    },
  ],
  metacritic: [
    { metric: 'Metascore', pattern: new RegExp(`Metascore\\s*[A-Za-z ]{0,40}?\\s*Based on ${COUNT} Critic Reviews?\\s*(?<value>\\d{1,3})(?![\\d.])`, 'i'), max: 100, noun: 'critic reviews' },
    {
      metric: 'Metacritic user score',
      pattern: new RegExp(`User score\\s*[A-Za-z ]{0,40}?\\s*Based on ${COUNT} User Ratings?\\s*(?<value>\\d{1,2}(?:\\.\\d)?)(?![\\d.])`, 'i'),
      max: 10,
      noun: 'user ratings',
    },
  ],
};

export function readFigures(platform: MoviePlatform, text: string): MovieFigure[] {
  const found: MovieFigure[] = [];
  for (const spec of PLATFORM_FIGURES[platform]) {
    const groups = spec.pattern.exec(text)?.groups;
    if (!groups?.count) continue;
    const value = Number(groups.value);
    if (!Number.isFinite(value) || value < 0 || value > spec.max) continue;
    found.push({
      metric: spec.metric,
      value: groups.value,
      max: spec.max,
      count: groups.count,
      noun: groups.noun ? groups.noun.replace(/\s+/g, ' ').toLowerCase() : spec.noun,
      percent: spec.percent === true,
    });
  }
  return found;
}

export function describeFigure(figure: MovieFigure): string {
  const lowerBound = figure.count.endsWith('+') ? ' (a lower bound)' : '';
  return figure.percent
    ? `${figure.metric} ${figure.value}% of ${figure.count} ${figure.noun}${lowerBound}`
    : `${figure.metric} ${figure.value}/${figure.max} from ${figure.count} ${figure.noun}${lowerBound}`;
}
