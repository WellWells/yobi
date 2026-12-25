import { t } from '../i18n';
import { askerStrings } from '../askerLanguage';

export interface ProductLabels {
  taxIncluded: string;
  taxExcluded: string;
  was(price: string): string;
  colors: string;
  sizes: string;
  lengths: string;
  stock: string;
  allColors: string;
  low(size: string): string;
  soldOut: string;
  material: string;
  care: string;
  sizeChart: string;
}

export function productLabels(): ProductLabels {
  const strings = askerStrings();
  return {
    taxIncluded: t(strings, 'flow.product.taxIncluded'),
    taxExcluded: t(strings, 'flow.product.taxExcluded'),
    was: (price) => t(strings, 'flow.product.was', { price }),
    colors: t(strings, 'flow.product.colors'),
    sizes: t(strings, 'flow.product.sizes'),
    lengths: t(strings, 'flow.product.lengths'),
    stock: t(strings, 'flow.product.stock'),
    allColors: t(strings, 'flow.product.allColors'),
    low: (size) => t(strings, 'flow.product.low', { size }),
    soldOut: t(strings, 'flow.product.soldOut'),
    material: t(strings, 'flow.product.material'),
    care: t(strings, 'flow.product.care'),
    sizeChart: t(strings, 'flow.product.sizeChart'),
  };
}

export interface Money {
  value: number;
  currency: string;
  symbol?: string;
}

export function shownMoney({ value, currency, symbol = '' }: Money): string {
  const digits = Number.isInteger(value) ? 0 : 2;
  if (/^[A-Z]{3}$/.test(currency)) {
    try {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
    } catch {
    }
  }
  const amount = value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return symbol ? `${symbol}${amount}` : currency ? `${currency} ${amount}` : amount;
}

export interface ItemPrice {
  now: Money;
  usual: Money;
}

export function priceText(items: readonly ItemPrice[], labels: Pick<ProductLabels, 'was'>): string {
  if (items.length === 0) return '';
  const lowest = items.reduce((a, b) => (b.now.value < a.now.value ? b : a));
  const highest = items.reduce((a, b) => (b.now.value > a.now.value ? b : a));
  const now = lowest.now.value === highest.now.value ? shownMoney(lowest.now) : `${shownMoney(lowest.now)} – ${shownMoney(highest.now)}`;
  const usual = items.reduce((a, b) => (b.usual.value > a.usual.value ? b : a)).usual;
  return usual.value > highest.now.value ? `${now} ${labels.was(shownMoney(usual))}` : now;
}

export interface ProductOption {
  key: string;
  name: string;
}

export type StockState = 'in' | 'low' | 'out' | '';

export interface StockItem {
  color: string;
  size: string;
  state: StockState;
}

export function optionLines(
  labels: Pick<ProductLabels, 'colors' | 'sizes' | 'lengths'>,
  options: { colors: readonly ProductOption[]; sizes: readonly ProductOption[]; lengths?: readonly ProductOption[] },
): string[] {
  const line = (label: string, list: readonly ProductOption[] = []): string => (list.length ? `${label}: ${list.map((option) => option.name).join(', ')}` : '');
  return [line(labels.colors, options.colors), line(labels.sizes, options.sizes), line(labels.lengths, options.lengths)].filter(Boolean);
}

export function stockLines(
  colors: readonly ProductOption[],
  sizes: readonly ProductOption[],
  items: readonly StockItem[],
  labels: Pick<ProductLabels, 'stock' | 'allColors' | 'low' | 'soldOut'>,
): string[] {
  if (!items.some((item) => item.state)) return [];
  const known = new Set(sizes.map((size) => size.key));
  const available = (item: StockItem): boolean => item.state === 'in' || item.state === 'low';
  const inStock = (color: string): string => {
    const shown = sizes.flatMap((size) => {
      const states = items.filter((item) => item.color === color && item.size === size.key).map((item) => item.state);
      if (states.includes('in')) return [size.name];
      return states.includes('low') ? [labels.low(size.name)] : [];
    });
    const others = items.filter((item) => item.color === color && item.size && !known.has(item.size) && available(item)).map((item) => item.size);
    return [...shown, ...new Set(others)].join(', ') || labels.soldOut;
  };
  const groups = colors.length ? colors : [{ key: '', name: '' }];
  const lines = groups.map((color) => ({ name: color.name, sizes: inStock(color.key) }));
  const same = lines.every((line) => line.sizes === lines[0].sizes);
  if (same) return [`${labels.stock}: ${lines.length > 1 ? `${labels.allColors} ` : ''}${lines[0].sizes}`];
  return [`${labels.stock}:`, ...lines.map((line) => `${line.name}: ${line.sizes}`)];
}
