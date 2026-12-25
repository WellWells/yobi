export function growthPct(current: number | null, base: number | null): number | null {
  if (current === null || base === null || base <= 0) return null;
  return round2(((current - base) / base) * 100);
}

export function sharePct(part: number | undefined, whole: number | undefined): number | null {
  if (part === undefined || whole === undefined || whole <= 0) return null;
  return round2((part / whole) * 100);
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function lots(shares: number | null, lotShares = 1_000): number | null {
  return shares === null ? null : Math.round((shares / lotShares) * 1_000) / 1_000;
}

export function amountText(thousand: number | null | undefined): string | null {
  if (thousand === null || thousand === undefined) return null;
  return `${(thousand / 100_000).toLocaleString('en-US', { maximumFractionDigits: 2 })} 億元`;
}
