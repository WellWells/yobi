import { t } from '../../i18n';
import { splitProtocolTail } from '../../chat/recapLine';
import { checkLegalAnswer } from '../../legalResearch/legalAnswer';
import type { LegalEvidence } from '../../legalResearch/legalEvidence';
import { sendLog } from '../../helpers';
import type { CitationSource } from '../../../shared/citations';
import { askerStrings } from '../../askerLanguage';

export function legalReply(answer: string, evidence: LegalEvidence, userWords: string, known: (n: number) => boolean = () => true): string {
  const { body: whole, tail } = splitProtocolTail(answer);
  const body = whole.replace(/^\s*(?:\*\*)?title(?:\*\*)?\s*[:：]\s*(?:\*\*)?[^\n]*\n+/i, '');
  const checked = checkLegalAnswer(splitCitationGroups(body, known), evidence, userWords);
  if (checked.removed || checked.corrected) {
    sendLog(`⚖️ [Legal] answer check: ${checked.removed} sentence(s) removed, ${checked.corrected} paragraph number(s) corrected`);
  }
  for (const { sentence, reason } of checked.dropped) {
    sendLog(`⚖️ [Legal] removed (${reason}): ${sentence.length > 120 ? `${sentence.slice(0, 120)}…` : sentence}`);
  }
  const strings = askerStrings();
  const notes = [
    checked.removed ? t(strings, 'agent.legal.removed', { count: String(checked.removed) }) : '',
    t(strings, 'agent.legal.disclaimer'),
  ].filter(Boolean).map((line) => `> ${line}`);
  return `${checked.text}\n\n${notes.join('\n>\n')}${tail ? `\n\n${tail}` : ''}`;
}

const CITATION_GROUP = /\[(\d{1,3}(?:\s*[,，、]\s*\d{1,3})+)\]/g;

export function splitCitationGroups(text: string, known: (n: number) => boolean): string {
  return text.replace(CITATION_GROUP, (group, list: string) => {
    const numbers = list.split(/\s*[,，、]\s*/).map(Number).filter(known);
    return numbers.length ? numbers.map((n) => `[${n}]`).join('') : group;
  });
}

export function legalSourcesRead(evidence: LegalEvidence): CitationSource[] {
  const seen = new Set<string>();
  return evidence.items.filter((item) => item.url && !seen.has(item.url) && seen.add(item.url))
    .map((item, index) => ({ id: index + 1, title: item.title, url: item.url }));
}
