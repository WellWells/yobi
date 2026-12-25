export const FEATURE_ID = /^0x[0-9a-f]+:0x([0-9a-f]+)$/i;

export function extractPlaceId(url: string): string {
  const ids = [...url.matchAll(/!1s(0x[0-9a-f]+:0x[0-9a-f]+)/gi)];
  if (ids.length === 0) return '';
  if (ids.length === 1) return ids[0][1];
  const flag = /!1b1(?=!|$|\?)/.exec(url);
  if (flag) {
    const before = ids.filter((m) => (m.index ?? 0) < flag.index);
    if (before.length > 0) return before[before.length - 1][1];
  }
  return ids[ids.length - 1][1];
}

export function featureIdOfCid(cid: string): string {
  return /^\d{1,20}$/.test(cid) ? `0x0:0x${BigInt(cid).toString(16)}` : '';
}

export function isFeatureId(id: string): boolean {
  return FEATURE_ID.test(id);
}

export function linkedPlaceId(url: string): string {
  const params = new URL(url).searchParams;
  const shared = params.get('ftid') ?? '';
  return featureIdOfCid(params.get('cid') ?? '') || (isFeatureId(shared) ? shared : '') || extractPlaceId(url);
}

export function placePageUrl(featureId: string): string {
  return `https://www.google.com/maps/place//data=!4m2!3m1!1s${featureId}`;
}
