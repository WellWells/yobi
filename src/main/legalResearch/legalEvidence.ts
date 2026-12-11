import type { LawIndex } from '../twLaw/lawIndex';

export interface LegalEvidenceItem {
  kind: 'statute' | 'court' | 'reference';
  title: string;
  url: string;
  text: string;
  law?: string;
  article?: string;
}

export interface LegalEvidence {
  items: LegalEvidenceItem[];
  index?: LawIndex;
}

export function createLegalEvidence(): LegalEvidence {
  return { items: [] };
}

export function addEvidence(evidence: LegalEvidence | undefined, items: readonly LegalEvidenceItem[]): void {
  if (!evidence) return;
  for (const item of items) {
    if (!item.text.trim()) continue;
    const same = evidence.items.find((known) => known.url === item.url && known.title === item.title);
    if (same) {
      if (!same.text.includes(item.text)) same.text = `${same.text}\n${item.text}`;
    } else {
      evidence.items.push({ ...item });
    }
  }
}
