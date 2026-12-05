export const EXPANDABLE_QUOTE_MARK = '[!EXPANDABLE]';

export function expandableQuote(markdown: string): string {
  return [EXPANDABLE_QUOTE_MARK, ...markdown.split('\n')].map((line) => (line ? `> ${line}` : '>')).join('\n');
}

export function unfoldExpandableQuotes(text: string): string {
  const out: string[] = [];
  const lines = text.split('\n');
  let inside = false;
  let fence: string | null = null;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (fence !== null) {
      if (line === fence) fence = null;
      out.push(line);
      continue;
    }
    if (/^`{3,}$/.test(line) && lines.indexOf(line, index + 1) > index) {
      inside = false;
      fence = line;
      out.push(line);
      continue;
    }
    if (line.startsWith('>') && line.replace(/^> ?/, '').trim() === EXPANDABLE_QUOTE_MARK) {
      inside = true;
      continue;
    }
    if (inside && line.startsWith('>')) {
      out.push(line.replace(/^> ?/, ''));
      continue;
    }
    inside = false;
    out.push(line);
  }
  return out.join('\n');
}

export function expandableQuoteBody(quoteText: string): string | null {
  const text = quoteText.replace(/\r\n?/g, '\n');
  const [first, ...rest] = text.split('\n');
  return first.trim() === EXPANDABLE_QUOTE_MARK ? rest.join('\n') : null;
}
