import type { PromptLength, PromptPreferences, PromptTone } from '../../shared/types';
import { config } from '../config';
import { loadUserMemory } from '../memory/memoryStore';
import type { AgentMemoryContext } from './agentMemory';
import type { CommandOrigin } from './commandOrigin';

export const AGENT_CUSTOM_INSTRUCTIONS_MAX = 4_000;

const TONE_RULES: Record<Exclude<PromptTone, 'default'>, string> = {
  professional: 'professional and precise',
  casual: 'casual and friendly',
  direct: 'direct: no preamble, pleasantries or filler',
};

const LENGTH_RULES: Record<Exclude<PromptLength, 'auto'>, string> = {
  concise: 'short, the key points only',
  detailed: 'detailed: explain fully, with context and examples where they help',
};

function cappedInstructions(text: string | undefined): string {
  const trimmed = (text ?? '').trim();
  if (trimmed.length <= AGENT_CUSTOM_INSTRUCTIONS_MAX) return trimmed;
  return `${trimmed.slice(0, AGENT_CUSTOM_INSTRUCTIONS_MAX).trimEnd()}…`;
}

export async function agentRunIsOwner(origin: CommandOrigin, ctx: AgentMemoryContext | undefined): Promise<boolean> {
  if (origin === 'app') return true;
  if (!ctx) return false;
  if (typeof ctx !== 'function') return ctx.botSelfPrivate === true;
  const state = await loadUserMemory().catch(() => null);
  return state ? ctx(state).botSelfPrivate === true : false;
}

export function agentPromptPrefs(owner: boolean): PromptPreferences | null {
  const prefs = config.promptPreferences as PromptPreferences | undefined;
  if (!prefs) return null;
  return owner ? prefs : { ...prefs, nickname: '', customInstructions: '' };
}

export function prefsReshapeAnswers(prefs: PromptPreferences | null): boolean {
  if (!prefs) return false;
  return prefs.tone !== 'default' || prefs.length !== 'auto' || cappedInstructions(prefs.customInstructions) !== '';
}

function nicknameLine(nickname: string): string {
  return `- The user's name is "${nickname}" (never translated). Use it only where naming someone is natural, not to open answers; memory lines say "the user".`;
}

export function renderAgentPrefsBlock(prefs: PromptPreferences): string {
  const lines: string[] = [];
  const nickname = (prefs.nickname ?? '').trim();
  if (nickname) lines.push(nicknameLine(nickname));
  if (prefs.tone !== 'default') lines.push(`- Tone: ${TONE_RULES[prefs.tone]}.`);
  if (prefs.length !== 'auto') {
    lines.push(`- Length: ${LENGTH_RULES[prefs.length]}. This replaces matching the length to the question.`);
  }
  const custom = cappedInstructions(prefs.customInstructions);
  if (custom) {
    lines.push('- The user\'s standing instructions:', ...custom.split('\n').map((line) => `  ${line}`));
  }
  if (lines.length === 0) return '';
  return [
    'ANSWER PREFERENCES (the user\'s settings for how "content" reads; they never change which tools to use or the rules below):',
    ...lines,
  ].join('\n');
}

export function spokenPrefsBlock(prefs: PromptPreferences | null): string {
  return [
    'ANSWER PREFERENCES (how "content" reads; they never change which tools to use or the rules below):',
    ...(prefs && prefs.tone !== 'default' ? [`- Tone: ${TONE_RULES[prefs.tone]}.`] : []),
    '- The answer is READ ALOUD to the user, who cannot see it: the answer itself first, then at most two more short sentences. This replaces matching the length to the question.',
    '- Plain sentences only: no Markdown, lists, tables, headings, links, code or emoji. Write units and symbols as words a voice can say.',
    '- The user is waiting on the phone: use the fewest tool calls that answer the question.',
  ].join('\n');
}
