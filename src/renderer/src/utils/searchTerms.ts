export function foldForSearch(text: string): string {
  if (!/[^\x00-\x7f]/.test(text)) return text.toLowerCase();
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const unit = text[i];
    if (stableUnit(text.charCodeAt(i))) {
      out += unit;
      continue;
    }
    const folded = unit.normalize('NFKC').toLowerCase();
    if (folded.length === 1) {
      out += folded;
      continue;
    }
    const lower = unit.toLowerCase();
    out += lower.length === 1 ? lower : unit;
  }
  return out;
}

function stableUnit(code: number): boolean {
  return (code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3041 && code <= 0x3096) || (code >= 0x30a1 && code <= 0x30fa) || (code >= 0xac00 && code <= 0xd7a3);
}

export function searchTerms(query: string): string[] {
  return [...new Set(foldForSearch(query).split(/\s+/).filter(Boolean))];
}

export function termsIn(folded: string, terms: readonly string[]): number {
  return terms.reduce((count, term) => (folded.includes(term) ? count + 1 : count), 0);
}

export function termRanges(text: string, terms: readonly string[], folded = foldForSearch(text)): Array<[number, number]> {
  const all: Array<[number, number]> = [];
  for (const term of terms) {
    for (let at = folded.indexOf(term); at >= 0; at = folded.indexOf(term, at + term.length)) {
      all.push([at, at + term.length]);
    }
  }
  all.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const ranges: Array<[number, number]> = [];
  let end = 0;
  for (const range of all) {
    if (range[0] < end) continue;
    ranges.push(range);
    end = range[1];
  }
  return ranges;
}
