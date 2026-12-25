import type { FlowDefinition } from '../../shared/types';

const MIN_FRAGMENT_CHARS = 2;

export function normalizeFlowName(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/[「」『』"“”'‘’]/g, '').replace(/\s+/g, ' ').trim();
}

export function exactFlows(query: string, flows: readonly FlowDefinition[]): FlowDefinition[] {
  const byId = flows.find((flow) => flow.id === query.trim());
  if (byId) return [byId];
  const wanted = normalizeFlowName(query);
  return wanted ? flows.filter((flow) => normalizeFlowName(flow.name) === wanted) : [];
}

export function fragmentFlows(query: string, flows: readonly FlowDefinition[]): FlowDefinition[] {
  const wanted = normalizeFlowName(query);
  if ([...wanted].length < MIN_FRAGMENT_CHARS) return [];
  return flows.filter((flow) => {
    const name = normalizeFlowName(flow.name);
    return [...name].length >= MIN_FRAGMENT_CHARS && (holds(name, wanted) || holds(wanted, name));
  });
}

export function flowStepKinds(flow: FlowDefinition): string[] {
  return [...new Set(flow.steps.map((step) => String(step.type)))];
}

const CJK_RUN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u30FC]+/gu;
const HAS_CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u30FC]/u;
const WORD = /[\p{L}\p{N}]+/gu;
const FILLER = new Set(['flow', 'flows', 'the', 'my', 'and', 'that', 'this', '流程', '這個', '那個', '一個', '我的']);
const NAME_WEIGHT = 3;
const ABOUT_WEIGHT = 2;

function queryTerms(query: string): string[] {
  const text = query.normalize('NFKC').toLowerCase();
  const terms = new Set<string>();
  for (const run of text.match(CJK_RUN) ?? []) {
    const chars = [...run];
    for (let index = 0; index + 1 < chars.length; index++) terms.add(`${chars[index]}${chars[index + 1]}`);
  }
  for (const word of text.replace(CJK_RUN, ' ').match(WORD) ?? []) {
    if ([...word].length >= MIN_FRAGMENT_CHARS) terms.add(word);
  }
  return [...terms].filter((term) => !FILLER.has(term));
}

function holds(text: string, term: string): boolean {
  if (HAS_CJK.test(term)) return text.includes(term);
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{Script=Latin}\\p{N}])${escaped}`, 'u').test(text);
}

export function searchFlows(query: string, flows: readonly FlowDefinition[]): FlowDefinition[] {
  const terms = queryTerms(query);
  if (terms.length === 0) return [];
  const scored = flows.map((flow) => {
    const name = flow.name.normalize('NFKC').toLowerCase();
    const about = flow.description.normalize('NFKC').toLowerCase();
    const kinds = flowStepKinds(flow).join(' ');
    const score = terms.reduce((sum, term) => sum
      + (holds(name, term) ? NAME_WEIGHT : 0) + (holds(about, term) ? ABOUT_WEIGHT : 0) + (holds(kinds, term) ? 1 : 0), 0);
    return { flow, score };
  });
  return scored
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || (b.flow.updatedAt ?? '').localeCompare(a.flow.updatedAt ?? ''))
    .map((entry) => entry.flow);
}
