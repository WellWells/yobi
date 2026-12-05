export const MODEL_CATALOG_MAX_AGE_MS = 12 * 60 * 60_000;

export const MODEL_CATALOG_RESTAMP_MS = 60 * 60_000;

interface Stamped {
  updatedAt: string;
}

function ageMs(catalog: Stamped, now: number): number {
  const at = Date.parse(catalog.updatedAt);
  return Number.isFinite(at) ? now - at : Number.POSITIVE_INFINITY;
}

export function isModelCatalogStale(catalog: Stamped | null, now: number = Date.now()): boolean {
  return !catalog || ageMs(catalog, now) > MODEL_CATALOG_MAX_AGE_MS;
}

export function needsModelCatalogRestamp(catalog: Stamped | null, now: number = Date.now()): boolean {
  return !!catalog && ageMs(catalog, now) > MODEL_CATALOG_RESTAMP_MS;
}
