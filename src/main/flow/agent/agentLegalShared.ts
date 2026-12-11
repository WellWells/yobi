import { addEvidence, type LegalEvidence, type LegalEvidenceItem } from '../../legalResearch/legalEvidence';
import type { ResearchSource } from './agentCitations';

export interface LegalToolOutcome {
  observation: string;
  status: 'ok' | 'error';
  sources?: ResearchSource[];
}

export function marker(n: number, url: string): string {
  return `[\\[${n}\\]](<${url.replaceAll('>', '%3E')}>)`;
}

export class SourceList {
  readonly sources: ResearchSource[] = [];
  readonly evidence: LegalEvidenceItem[] = [];

  add(title: string, url: string, text: string, kind: LegalEvidenceItem['kind'], extra: Partial<LegalEvidenceItem> = {}): string {
    let at = this.sources.findIndex((source) => source.link === url);
    if (at < 0) {
      this.sources.push({ title, link: url });
      at = this.sources.length - 1;
    }
    this.evidence.push({ kind, title, url, text, ...extra });
    return marker(at + 1, url);
  }
}

export function finish(list: SourceList, lines: string[], evidence: LegalEvidence | undefined): LegalToolOutcome {
  addEvidence(evidence, list.evidence);
  return { observation: lines.join('\n'), status: 'ok', ...(list.sources.length ? { sources: list.sources } : {}) };
}

export function failure(message: string): LegalToolOutcome {
  return { observation: `ERROR: ${message}`, status: 'error' };
}

export function deadline(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const limit = AbortSignal.timeout(ms);
  return signal ? AbortSignal.any([signal, limit]) : limit;
}
