export type FastRetailingBrand = 'UNIQLO' | 'GU';

export interface UniqloLink {
  id: string;
  author: string;
  url: string;
  brand: FastRetailingBrand;
  system: 'global' | 'tw';
  region: string;
  language: string;
  product: string;
  priceGroup: string;
  color: string;
}

interface Store {
  brand: FastRetailingBrand;
  host: string;
  mobile: string;
}

const STORES: readonly Store[] = [
  { brand: 'UNIQLO', host: 'www.uniqlo.com', mobile: 'm.uniqlo.com' },
  { brand: 'GU', host: 'www.gu-global.com', mobile: 'm.gu-global.com' },
];

const GLOBAL_PATH = /^\/([a-z]{2}(?:-[a-z]{2})?)\/([a-z]{2}(?:[-_][a-z]{2,4})?)\/products\/([a-z]\d{6}-\d{3})(?:\/(\d{2}))?\/?$/i;
const TW_PATH = /^\/tw\/zh_tw\/product-detail\.html$/i;
const TW_MOBILE_PATH = /^\/tw\/product\/?$/i;
const TW_PRODUCT = /^u\d{13}$/i;
const TW_ITEM = /^u\d{16}$/i;
const COLOR = /^\d{2}$/;

function storeOf(hostname: string): { store: Store; mobile: boolean } | null {
  for (const store of STORES) {
    const bare = store.host.replace(/^www\./, '');
    if (hostname === store.host || hostname === bare) return { store, mobile: false };
    if (hostname === store.mobile) return { store, mobile: true };
  }
  return null;
}

function urlOf(raw: string, store: Store): URL | null {
  const trimmed = raw.trim();
  const bare = store.host.replace(/^www\./, '').replace(/\./g, '\\.');
  if (!new RegExp(`^(?:https?://)?(?:www\\.|m\\.)?${bare}/`, 'i').test(trimmed)) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

function globalLink(url: URL, store: Store): UniqloLink | null {
  const match = GLOBAL_PATH.exec(url.pathname);
  if (!match) return null;
  const region = match[1].toLowerCase();
  const language = match[2].toLowerCase();
  const product = match[3].toUpperCase();
  const priceGroup = match[4] ?? '00';
  const asked = url.searchParams.get('colorDisplayCode') ?? '';
  const color = COLOR.test(asked) ? asked : '';
  const page = `https://${store.host}/${region}/${language}/products/${product}/${priceGroup}`;
  return {
    id: `${region}-${product}-${priceGroup}`,
    author: '',
    url: color ? `${page}?colorDisplayCode=${color}` : page,
    brand: store.brand,
    system: 'global',
    region,
    language,
    product,
    priceGroup,
    color,
  };
}

function taiwanLink(url: URL, store: Store, mobile: boolean): UniqloLink | null {
  if (!(mobile ? TW_MOBILE_PATH : TW_PATH).test(url.pathname)) return null;
  const product = (url.searchParams.get(mobile ? 'pid' : 'productCode') ?? '').toLowerCase();
  if (!TW_PRODUCT.test(product)) return null;
  const item = (url.searchParams.get(mobile ? 'skuId' : 'productId') ?? '').toLowerCase();
  const color = TW_ITEM.test(item) && item.startsWith(product) ? item : '';
  const page = `https://${store.host}/tw/zh_TW/product-detail.html?productCode=${product}`;
  return {
    id: `tw-${product}`,
    author: '',
    url: color ? `${page}&productId=${color}` : page,
    brand: store.brand,
    system: 'tw',
    region: 'tw',
    language: 'zh_TW',
    product,
    priceGroup: '',
    color,
  };
}

function parseStoreUrl(raw: string, brand: FastRetailingBrand): UniqloLink | null {
  const store = STORES.find((entry) => entry.brand === brand);
  const url = store ? urlOf(raw, store) : null;
  if (!store || !url || url.username || url.password || url.port) return null;
  const found = storeOf(url.hostname);
  if (found?.store !== store) return null;
  return found.mobile ? taiwanLink(url, store, true) : (globalLink(url, store) ?? taiwanLink(url, store, false));
}

export function parseUniqloUrl(raw: string): UniqloLink | null {
  return parseStoreUrl(raw, 'UNIQLO');
}

export function parseGuUrl(raw: string): UniqloLink | null {
  return parseStoreUrl(raw, 'GU');
}

export function parseFastRetailingUrl(raw: string): UniqloLink | null {
  return parseUniqloUrl(raw) ?? parseGuUrl(raw);
}

export function storeName(link: Pick<UniqloLink, 'brand' | 'region'>): string {
  return `${link.brand} ${link.region.toUpperCase()}`;
}

export function storeHost(link: Pick<UniqloLink, 'brand'>): string {
  return STORES.find((store) => store.brand === link.brand)?.host ?? 'www.uniqlo.com';
}
