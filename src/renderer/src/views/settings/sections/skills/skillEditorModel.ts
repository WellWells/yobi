import { SKILL_FILE } from '../../../../../../shared/agentSkills';
import type { SkillTextFiles } from '../../../../../../shared/skillAuthoring';
import type { SkillAiMode } from './SkillAiBar';

export type SkillEditKind = 'edit' | 'new' | 'conversation';

const FILE_RANK = [/^SKILL\.md$/, /^scripts\//, /^references\//, /^evals\//] as const;

function rank(rel: string): number {
  const at = FILE_RANK.findIndex((pattern) => pattern.test(rel));
  return at < 0 ? FILE_RANK.length : at;
}

export function fileOrder(paths: readonly string[]): string[] {
  return [...paths].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

export function isPristineFiles(files: SkillTextFiles, openedWith: SkillTextFiles): boolean {
  if (Object.values(files).every((text) => !text.trim())) return true;
  const paths = Object.keys(files);
  return paths.length === Object.keys(openedWith).length && paths.every((rel) => files[rel] === openedWith[rel]);
}

export function skillAiMode(kind: SkillEditKind, files: SkillTextFiles, openedWith: SkillTextFiles): SkillAiMode {
  if (kind === 'edit' || !isPristineFiles(files, openedWith)) return 'revise';
  return kind === 'conversation' ? 'conversation' : 'new';
}

export function applyDraft(current: SkillTextFiles, draft: SkillTextFiles, changed: readonly string[]): SkillTextFiles {
  const next = { ...current };
  for (const rel of changed) {
    if (draft[rel] !== undefined) next[rel] = draft[rel];
  }
  return next;
}

export function hasScripts(files: SkillTextFiles): boolean {
  return Object.keys(files).some((rel) => rel.startsWith('scripts/'));
}

export function activeFile(files: SkillTextFiles, wanted: string): string {
  return files[wanted] !== undefined ? wanted : SKILL_FILE;
}
