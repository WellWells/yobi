export function editDistance(a: string, b: string): number {
  const s = [...a];
  const t = [...b];
  let prev = Array.from({ length: t.length + 1 }, (_, j) => j);
  for (let i = 1; i <= s.length; i++) {
    const row = [i];
    for (let j = 1; j <= t.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (s[i - 1] === t[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return prev[t.length];
}

function fold(name: string): string {
  return name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

export function nearestName(wrong: string, names: readonly string[]): string | null {
  const target = fold(wrong);
  if (!target) return null;
  const limit = Math.max(2, Math.floor(target.length / 3));
  let best: string | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  let tied = false;
  for (const name of names) {
    const distance = editDistance(target, fold(name));
    if (distance < bestDistance) {
      best = name;
      bestDistance = distance;
      tied = false;
    } else if (distance === bestDistance && fold(name) !== fold(best ?? '')) {
      tied = true;
    }
  }
  return best !== null && bestDistance <= limit && !tied ? best : null;
}

export function didYouMean(wrong: string, names: readonly string[]): string {
  const near = nearestName(wrong, names);
  return near && near !== wrong ? ` Did you mean "${near}"?` : '';
}
