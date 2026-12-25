const YEAR_2100 = Date.UTC(2100, 0, 1);

export const isReadTime = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v < YEAR_2100;
