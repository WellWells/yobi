import { randomBytes } from 'node:crypto';

const MAX_ENTRIES = 500;

function newToken(): string {
  return randomBytes(6).toString('base64url');
}

interface ChoiceEntry {
  chatKey: string;
  runId: string;
  choices: string[];
  pressed?: true;
}

export type ChoicePress =
  | { kind: 'answer'; text: string; choices: string[]; waits: (pendingRunId: string | null) => boolean }
  | { kind: 'notYours' }
  | { kind: 'stale' };

export interface BotButtonRegistry {
  registerChoices: (chatKey: string, runId: string, choices: readonly string[]) => string;
  retireChoices: (chatKey: string) => void;
  pressChoice: (token: string, index: number, chatKey: string, pendingRunId: string | null) => ChoicePress;
  registerLine: (line: string) => string;
  lineOf: (token: string) => string | null;
  clear: () => void;
}

function remember<V>(map: Map<string, V>, key: string, value: V): void {
  map.set(key, value);
  while (map.size > MAX_ENTRIES) map.delete(map.keys().next().value as string);
}

export function createBotButtonRegistry(): BotButtonRegistry {
  const choices = new Map<string, ChoiceEntry>();
  const lines = new Map<string, string>();
  return {
    registerChoices: (chatKey, runId, list) => {
      const token = newToken();
      remember(choices, token, { chatKey, runId, choices: [...list] });
      return token;
    },
    retireChoices: (chatKey) => {
      for (const [token, entry] of choices) if (entry.chatKey === chatKey) choices.delete(token);
    },
    pressChoice: (token, index, chatKey, pendingRunId) => {
      const entry = choices.get(token);
      const text = entry?.choices[index];
      if (!entry || entry.pressed) return { kind: 'stale' };
      if (entry.chatKey !== chatKey) return { kind: 'notYours' };
      if (text === undefined || entry.runId !== pendingRunId) return { kind: 'stale' };
      entry.pressed = true;
      return {
        kind: 'answer', text, choices: entry.choices,
        waits: (pending) => pending === entry.runId && choices.get(token) === entry,
      };
    },
    registerLine: (line) => {
      const token = newToken();
      remember(lines, token, line);
      return token;
    },
    lineOf: (token) => lines.get(token) ?? null,
    clear: () => {
      choices.clear();
      lines.clear();
    },
  };
}

export function buttonData(prefix: string, token: string, index?: number): string {
  return index === undefined ? `${prefix}:${token}` : `${prefix}:${token}:${index}`;
}

export function parseButtonData(data: string): { prefix: string; token: string; index?: number } | null {
  const match = /^([a-z]{2,8}):([A-Za-z0-9_-]{4,32})(?::(\d{1,2}))?$/.exec(data);
  if (!match) return null;
  return { prefix: match[1]!, token: match[2]!, ...(match[3] !== undefined ? { index: Number(match[3]) } : {}) };
}

export const CHOICE_BUTTON_PREFIX = 'ak';
export const LINE_BUTTON_PREFIX = 'fb';
