import { SKILL_FILE, hasFatalIssue, parseSkillMarkdown, skillTriggerText } from '../../shared/agentSkills';
import type { SkillTextFiles, SkillTryResult, SkillTryScript } from '../../shared/skillAuthoring';
import type { AgentTraceEvent } from '../../shared/types';
import { offeredSkills } from '../flow/agent/agentSkillTool';
import { runAgent } from '../flow/agent/agentEngine';
import { skillTestScope } from '../flow/agent/agentTools';
import type { FlowExecutorDeps } from '../flow/types';
import { sendLog } from '../helpers';
import { getByokContextTokensForUrl } from '../providers/byokModelLimits';
import type { AgentSkillEntry } from './skillStore';
import { stageSkillDraft } from './skillTextFiles';

export const TRY_MAX_TURNS = 8;

export interface SkillTryRun {
  files: SkillTextFiles;
  base?: string;
  request: string;
  installed: readonly AgentSkillEntry[];
  providerUrl: string;
  deps: FlowExecutorDeps;
  signal?: AbortSignal;
}

function skillWatcher(names: readonly string[]): { onTrace: (event: AgentTraceEvent) => void; loaded: string[]; scripts: SkillTryScript[] } {
  const loaded: string[] = [];
  const scripts: SkillTryScript[] = [];
  const pending = new Map<number, SkillTryScript>();
  const nameOf = (raw: string): string => names.find((name) => name.toLowerCase() === raw.trim().toLowerCase()) ?? raw.trim();
  return {
    loaded,
    scripts,
    onTrace: (event) => {
      if (event.kind === 'tool' && event.tool === 'use_skill') {
        const skill = nameOf(event.config.skill ?? '');
        if (skill && !loaded.includes(skill)) loaded.push(skill);
        const command = [event.config.run, event.config.args].map((part) => part?.trim() ?? '').filter(Boolean).join(' ');
        if (command) pending.set(event.turn, { skill, command, ok: false });
      }
      if (event.kind === 'observation' && event.tool === 'use_skill') {
        const script = pending.get(event.turn);
        if (!script) return;
        pending.delete(event.turn);
        scripts.push({ ...script, ok: event.status === 'ok' });
      }
    },
  };
}

export async function runSkillTry(run: SkillTryRun): Promise<SkillTryResult> {
  const doc = run.files[SKILL_FILE];
  if (doc === undefined || !run.request.trim()) return { ok: false, reason: 'invalid' };
  const parsed = parseSkillMarkdown(doc, run.base ?? '');
  if (!parsed.name || hasFatalIssue(parsed.issues)) return { ok: false, reason: 'invalid' };
  const draft: AgentSkillEntry = { name: parsed.name, trigger: skillTriggerText(parsed), modelInvocable: parsed.modelInvocable };
  const entries = [...run.installed.filter((entry) => entry.name !== run.base && entry.name !== draft.name), draft];
  if (!offeredSkills(entries, run.request).some((entry) => entry.name === draft.name)) return { ok: false, reason: 'onlyNamed' };
  const staged = await stageSkillDraft(run.files, run.base);
  const watcher = skillWatcher(entries.map((entry) => entry.name));
  try {
    sendLog(`🧩 [Skills] trying "${draft.name}" on ${run.providerUrl}`);
    const result = await runAgent(run.request, run.providerUrl, run.deps, {
      toolScope: skillTestScope(),
      noConnectors: true,
      skillEntries: entries,
      skillDirOf: (name) => (name === draft.name ? staged.dir : null),
      maxTurns: TRY_MAX_TURNS,
      getContextTokens: getByokContextTokensForUrl,
      onTrace: watcher.onTrace,
      ...(run.signal ? { signal: run.signal } : {}),
    });
    const answer = result.kind === 'answer' ? result.answer : result.question;
    sendLog(`🧩 [Skills] try "${draft.name}": loaded ${watcher.loaded.join(', ') || 'no skill'}, ${watcher.scripts.length} script run(s)`);
    return { ok: true, draft: draft.name, answer, loaded: [...watcher.loaded], scripts: [...watcher.scripts] };
  } finally {
    await staged.dispose();
  }
}
