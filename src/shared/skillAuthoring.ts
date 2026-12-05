import { SKILL_DESCRIPTION_MAX, isValidSkillName, skillSlug } from './agentSkills';

export const SKILL_DRAFT_REQUEST_MAX = 4_000;
export const SKILL_DRAFT_CONVERSATION_MAX = 14_000;
export const SKILL_DRAFT_DESCRIPTION_MAX = 600;

export const DRAFT_CALL_BUDGET = 3;

export interface SkillDraftPrior {
  questions: string[];
  answers: string[];
  calls: number;
  useAssumptions: boolean;
}

export type SkillDraftRequest = (
  | { mode: 'describe'; request: string; providerUrl?: string; prior?: SkillDraftPrior }
  | { mode: 'conversation'; conversationPath: string; request?: string; providerUrl?: string; prior?: SkillDraftPrior }
  | {
    mode: 'revise'; files: SkillTextFiles; others?: SkillOtherFile[]; name?: string; request: string; fixProblems?: boolean;
    authored?: string[]; providerUrl?: string; prior?: SkillDraftPrior;
  }
) & {
  draftId?: string;
};

export type SkillDraftFailure = 'cancelled' | 'failed' | 'invalid';

export type SkillDraftCallPurpose = 'write' | 'conversation' | 'revise' | 'answers' | 'reformat';

export type SkillDraftStep =
  | { kind: 'model'; purpose: SkillDraftCallPurpose; call: number; budget: number }
  | { kind: 'unusable' }
  | { kind: 'lint'; errors: number; runs: number }
  | { kind: 'run'; done: number; total: number; failed: number };

export type SkillCheckStep = Extract<SkillDraftStep, { kind: 'lint' | 'run' }>;

export interface SkillDraftProgress {
  draftId: string;
  step: SkillDraftStep;
}

export type SkillDraftResult =
  | { ok: true; kind: 'questions'; questions: string[]; calls: number }
  | {
    ok: true;
    kind: 'files';
    name: string;
    files: SkillTextFiles;
    changed: string[];
    report: SkillVerifyReport;
    calls: number;
  }
  | { ok: false; reason: SkillDraftFailure; error?: string };

export interface SkillTestRequest {
  files: SkillTextFiles;
  others?: SkillOtherFile[];
  name?: string;
  authored?: string[];
}

export type SkillTestResult = { ok: true; report: SkillVerifyReport } | { ok: false; reason: 'invalid' | 'cancelled' };

export interface SkillTryRequest {
  files: SkillTextFiles;
  request: string;
  name?: string;
  providerUrl?: string;
}

export interface SkillTryScript {
  skill: string;
  command: string;
  ok: boolean;
}

export type SkillTryResult =
  | {
    ok: true;
    draft: string;
    answer: string;
    loaded: string[];
    scripts: SkillTryScript[];
  }
  | { ok: false; reason: SkillDraftFailure | 'onlyNamed'; error?: string };

export type SkillTextFiles = Record<string, string>;

export interface SkillOtherFile {
  rel: string;
  size: number;
}

export interface SkillFilesView {
  files: SkillTextFiles;
  others: SkillOtherFile[];
}

export type SkillCheckCode =
  | 'fileNotAllowed'
  | 'tooManyFiles'
  | 'fileTooLarge'
  | 'missingFile'
  | 'unreferencedScript'
  | 'noExample'
  | 'incompleteEnumeration'
  | 'packageImport'
  | 'skillMd';

export interface SkillCheckIssue {
  level: 'error' | 'warning';
  code: SkillCheckCode;
  file?: string;
  detail?: string;
  line?: number;
}

export interface ScriptRunResult {
  script: string;
  args: string[];
  ok: boolean;
  exitCode: number | null;
  timedOut: boolean;
  stdout: string;
  stderr: string;
}

export interface SkillVerifyReport {
  issues: SkillCheckIssue[];
  runs: ScriptRunResult[];
}

export function scriptCommandLine(script: string, args: readonly string[]): string {
  const quoted = args.map((arg) => (arg === '' || /[\s"']/.test(arg) ? JSON.stringify(arg) : arg));
  return ['node', script, ...quoted].join(' ');
}

export interface SkillDraft {
  name: string;
  description: string;
  instructions: string;
}

export function draftSkillName(raw: string, taken: ReadonlySet<string>): string {
  const base = isValidSkillName(raw) ? raw : skillSlug(raw);
  if (!base || !taken.has(base)) return base;
  for (let n = 2; n < 100; n++) {
    const candidate = `${base.slice(0, 60)}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
  return base;
}

function descriptionLine(description: string): string {
  const flat = description.replace(/\s+/g, ' ').trim().slice(0, SKILL_DESCRIPTION_MAX);
  return `description: ${JSON.stringify(flat)}`;
}

export function skillDocFromDraft(draft: SkillDraft): string {
  return ['---', `name: ${draft.name}`, descriptionLine(draft.description), '---', '', draft.instructions.trim(), ''].join('\n');
}

export function reviseSkillDoc(doc: string, draft: SkillDraft): string {
  const text = doc.replace(/^﻿/, '');
  const lines = text.split(/\r?\n/);
  const end = lines[0]?.trim() === '---' ? lines.findIndex((line, i) => i > 0 && /^(---|\.\.\.)\s*$/.test(line)) : -1;
  if (end < 0) return skillDocFromDraft(draft);
  const head = lines.slice(1, end);
  const setKey = (key: string, line: string, insertAt: number): void => {
    const at = head.findIndex((entry) => new RegExp(`^${key}\\s*:`).test(entry));
    if (at < 0) {
      head.splice(insertAt, 0, line);
      return;
    }
    let next = at + 1;
    while (next < head.length && /^\s+\S/.test(head[next])) next += 1;
    head.splice(at, next - at, line);
  };
  setKey('name', `name: ${draft.name}`, 0);
  setKey('description', descriptionLine(draft.description), 1);
  return ['---', ...head, '---', '', draft.instructions.trim(), ''].join('\n');
}
