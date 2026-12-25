import { extractTemplateVariables } from './templateVariables';

export type PromptAuthorKind = 'youtube' | 'maps' | 'flowPrompt' | 'botMessage' | 'emailBody' | 'instructions' | 'chatMessage';

export const PROMPT_AUTHOR_KINDS: readonly PromptAuthorKind[] = ['youtube', 'maps', 'flowPrompt', 'botMessage', 'emailBody', 'instructions', 'chatMessage'];

export const FLOW_DRAFT_KINDS: ReadonlySet<PromptAuthorKind> = new Set<PromptAuthorKind>(['flowPrompt', 'botMessage', 'emailBody']);

export const PROMPT_TEMPLATE_MAX_CHARS = 60_000;

export const PROMPT_PLACEHOLDERS = {
  youtube: ['url', 'transcript', 'language', 'title'],
  maps: ['place', 'reviews', 'language', 'rating', 'total', 'positive', 'distribution', 'verdict'],
} as const satisfies Partial<Record<PromptAuthorKind, readonly string[]>>;

export interface PromptDraftVariable {
  name: string;
  hint?: string;
}

export interface PromptDraftContext {
  flowName?: string;
  flowDescription?: string;
  stepLabel?: string;
  tone?: string;
  length?: string;
}

export interface PromptAuthorRequest {
  id: string;
  kind: PromptAuthorKind;
  instructions: string;
  currentPrompt: string;
  targetUrl: string;
  variables?: PromptDraftVariable[];
  context?: PromptDraftContext;
}

export type PromptAuthorResult =
  | { ok: true; prompt: string; notes?: string[] }
  | { ok: false; error: string; cancelled?: boolean };

export function unknownDraftVariables(draft: string, variables: readonly PromptDraftVariable[], base: string): string[] {
  const allowed = new Set([...variables.map((variable) => variable.name.trim()), ...extractTemplateVariables(base)]);
  return extractTemplateVariables(draft).filter((name) => !allowed.has(name));
}

export function draftVariableChanges(base: string, draft: string): { added: string[]; removed: string[] } {
  const before = extractTemplateVariables(base);
  const after = extractTemplateVariables(draft);
  return {
    added: after.filter((name) => !before.includes(name)),
    removed: before.filter((name) => !after.includes(name)),
  };
}
