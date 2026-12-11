const MIN_REPEATED_LINES = 2;
const MIN_LINE_CHARS = 4;

function foldLine(line: string): string {
  return line.replace(/^[\s>*_#-]+|[\s*_]+$/g, '').replace(/\s+/g, ' ').toLowerCase();
}

export function dropRepeatedLines(answer: string, shown: Iterable<string>): string {
  const shownLines = new Set<string>();
  for (const text of shown) {
    for (const line of text.split('\n')) {
      const folded = foldLine(line);
      if (folded.length >= MIN_LINE_CHARS) shownLines.add(folded);
    }
  }
  const lines = answer.split('\n');
  const repeats = (line: string): boolean => shownLines.has(foldLine(line));
  if (lines.filter(repeats).length < MIN_REPEATED_LINES) return answer;
  return lines.filter((line) => !repeats(line)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
