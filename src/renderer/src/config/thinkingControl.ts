import { PROVIDER_URLS } from '../../../shared/types';
import type { GeminiModelState } from '../../../shared/geminiModels';
import { selectedClaudeEffort, selectedClaudeModel } from '../../../shared/claudeModels';
import type { ClaudeModelState } from '../../../shared/claudeModels';
import { selectedChatgptEffort, selectedChatgptModel } from '../../../shared/chatgptModels';
import type { ChatgptModelState } from '../../../shared/chatgptModels';

export type ThinkingProvider = 'gemini' | 'claude' | 'chatgpt';
export type ThinkingLevelProvider = 'claude' | 'chatgpt';

export interface ThinkingLevel {
  id: string;
  pageLabel: string;
}

export type ThinkingControl =
  | { kind: 'none' }
  | { kind: 'toggle'; provider: ThinkingProvider; on: boolean }
  | {
    kind: 'menu';
    provider: ThinkingLevelProvider;
    toggle: { on: boolean } | null;
    levels: ThinkingLevel[];
    level: string;
    active: boolean;
  };

export interface ThinkingSources {
  gemini: GeminiModelState | null;
  claude: ClaudeModelState | null;
  chatgpt: ChatgptModelState | null;
  signedOut: boolean;
}

const NONE: ThinkingControl = { kind: 'none' };

export function thinkingControl(url: string, sources: ThinkingSources): ThinkingControl {
  if (sources.signedOut) return NONE;
  if (url === PROVIDER_URLS.gemini) return geminiControl(sources.gemini);
  if (url === PROVIDER_URLS.claude) return claudeControl(sources.claude);
  if (url === PROVIDER_URLS.chatgpt) return chatgptControl(sources.chatgpt);
  return NONE;
}

function geminiControl(state: GeminiModelState | null): ThinkingControl {
  if (!state?.catalog?.thinking) return NONE;
  return { kind: 'toggle', provider: 'gemini', on: state.choice.extendedThinking === true };
}

function claudeControl(state: ClaudeModelState | null): ThinkingControl {
  const options = selectedClaudeModel(state)?.options;
  if (!state || !options) return NONE;
  const toggle = options.thinking ? { on: state.choice.thinking === true } : null;
  if (options.efforts.length === 0) {
    return toggle ? { kind: 'toggle', provider: 'claude', on: toggle.on } : NONE;
  }
  return {
    kind: 'menu',
    provider: 'claude',
    toggle,
    levels: options.efforts.map((effort) => ({ id: effort.id, pageLabel: effort.label })),
    level: selectedClaudeEffort(state)?.id ?? '',
    active: toggle ? toggle.on : true,
  };
}

function chatgptControl(state: ChatgptModelState | null): ThinkingControl {
  const catalog = state?.catalog;
  if (!state || !catalog) return NONE;
  if (catalog.models.length === 0) {
    return catalog.thinking
      ? { kind: 'toggle', provider: 'chatgpt', on: state.choice.thinking === true }
      : NONE;
  }
  const efforts = selectedChatgptModel(state)?.efforts ?? [];
  if (efforts.length < 2) return NONE;
  const level = selectedChatgptEffort(state)?.id ?? '';
  return {
    kind: 'menu',
    provider: 'chatgpt',
    toggle: null,
    levels: efforts.map((effort) => ({ id: effort.id, pageLabel: effort.label })),
    level,
    active: level !== '' && !isInstantEffort(level),
  };
}

export function isInstantEffort(id: string): boolean {
  return id.split(':')[0] === 'instant';
}

const LEVEL_KEYS: Record<ThinkingLevelProvider, Record<string, string>> = {
  claude: {
    low: 'chat.thinkingMode.level.low',
    medium: 'chat.thinkingMode.level.medium',
    high: 'chat.thinkingMode.level.high',
    xhigh: 'chat.thinkingMode.level.xhigh',
    max: 'chat.thinkingMode.level.max',
  },
  chatgpt: {
    instant: 'chat.thinkingMode.level.instant',
    'thinking:standard': 'chat.thinkingMode.level.medium',
    'thinking:extended': 'chat.thinkingMode.level.high',
    'thinking:max': 'chat.thinkingMode.level.xhigh',
  },
};

export function thinkingLevelLabel(
  provider: ThinkingLevelProvider,
  level: ThinkingLevel,
  t: (key: string) => string,
): string {
  const key = LEVEL_KEYS[provider][level.id];
  return key ? t(key) : level.pageLabel;
}

export function thinkingPillLabel(control: ThinkingControl, t: (key: string) => string): string {
  const base = t('chat.thinkingMode.label');
  if (control.kind === 'toggle' && control.on) return `${base} · ${t('chat.thinkingMode.on')}`;
  if (control.kind !== 'menu' || !control.active) return base;
  const level = control.levels.find((entry) => entry.id === control.level);
  return level ? `${base} · ${thinkingLevelLabel(control.provider, level, t)}` : base;
}
