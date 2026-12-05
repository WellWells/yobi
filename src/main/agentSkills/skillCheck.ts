import type { SkillCheckStep, SkillOtherFile, SkillTextFiles, SkillVerifyReport } from '../../shared/skillAuthoring';
import { lintSkill, runScriptExamples, scriptExamples } from './skillVerify';
import { stageSkillDraft } from './skillTextFiles';

export interface SkillCheckOptions {
  authored?: ReadonlySet<string>;
  others?: readonly SkillOtherFile[];
  base?: string;
  signal?: AbortSignal;
  onStep?: (step: SkillCheckStep) => void;
}

export async function checkSkillFiles(files: SkillTextFiles, opts: SkillCheckOptions = {}): Promise<SkillVerifyReport> {
  const issues = lintSkill(files, { authored: opts.authored ?? new Set(), others: (opts.others ?? []).map((file) => file.rel) });
  const examples = scriptExamples(files);
  const total = examples.length;
  opts.onStep?.({ kind: 'lint', errors: issues.filter((entry) => entry.level === 'error').length, runs: total });
  if (total === 0) return { issues, runs: [] };
  const staged = await stageSkillDraft(files, opts.base);
  try {
    const runs = await runScriptExamples(staged.dir, examples, {
      signal: opts.signal,
      onRun: (done, failed) => opts.onStep?.({ kind: 'run', done, total, failed }),
    });
    return { issues, runs };
  } finally {
    await staged.dispose();
  }
}
