export const KB_NOTE_SECTIONS = ['SUMMARY', 'KEY TOPICS', 'KEY FACTS', 'SEARCH TERMS', 'FULL TEXT'] as const;

export interface KbNote {
  summary: string;
  topics: string[];
  facts: string[];
  terms: string[];
  fullText: string;
}

const LEGACY_LEAD = 'WHAT IT IS';

function lines(body: string): string[] {
  return body.split(/\r?\n/).map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean);
}

export function parseKbNote(text: string): KbNote | null {
  const labels = [LEGACY_LEAD, ...KB_NOTE_SECTIONS];
  const pattern = new RegExp(`^\\s*(?:\\*\\*|#+\\s*)?(${labels.join('|')})(?:\\*\\*)?\\s*[:：](?:\\*\\*)?`, 'gm');
  const marks = [...text.matchAll(pattern)];
  if (marks.length === 0) return null;
  const sections = new Map<string, string>();
  marks.forEach((mark, i) => {
    const start = (mark.index ?? 0) + mark[0].length;
    const end = marks[i + 1]?.index ?? text.length;
    const label = mark[1] ?? '';
    sections.set(label, `${sections.get(label) ?? ''}\n${text.slice(start, end)}`.trim());
  });
  const lead = sections.get(LEGACY_LEAD) ?? '';
  const summary = [lead, sections.get('SUMMARY') ?? ''].filter(Boolean).join('\n');
  const terms = (sections.get('SEARCH TERMS') ?? '').split(/[,，、\n]/).map((term) => term.trim()).filter(Boolean);
  const fullText = (sections.get('FULL TEXT') ?? '').trim();
  return {
    summary: lines(summary).join(lead ? '\n' : ' '),
    topics: lines(sections.get('KEY TOPICS') ?? ''),
    facts: lines(sections.get('KEY FACTS') ?? ''),
    terms,
    fullText: fullText === '-' ? '' : fullText,
  };
}
