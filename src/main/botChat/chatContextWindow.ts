import type { AgentChatLine } from '../../shared/types';

export const CHAT_CONTEXT_LIMITS = {
  unrepliedWindowMs: 2 * 60 * 60 * 1_000,
  recapWindowMs: 6 * 60 * 60 * 1_000,
  beforeReplied: 6,
  afterReplied: 12,
  unrepliedLines: 12,
  lineTextMax: 500,
  contextCharsMax: 3_000,
  recapCharsMax: 15_000,
  recapBeforeReplied: 3,
} as const;

export interface ChatTalkEntry {
  id: string | number;
  atMs: number;
  fromId?: string | number;
  from: string;
  text: string;
}

export interface ChatTalkRequest {
  atMs: number;
  repliedId?: string | number;
  askerId?: string | number;
  recap?: boolean;
}

export function chatStamp(ms: number): string {
  const date = new Date(ms);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function fitToBudget(lines: AgentChatLine[], budget: number): AgentChatLine[] {
  let total = lines.reduce((sum, line) => sum + line.from.length + line.text.length + 4, 0);
  let start = 0;
  while (total > budget && start < lines.length - 1) {
    total -= lines[start].from.length + lines[start].text.length + 4;
    start += 1;
  }
  return lines.slice(start);
}

export function chatContextLines(log: readonly ChatTalkEntry[], request: ChatTalkRequest): AgentChatLine[] {
  const limits = CHAT_CONTEXT_LIMITS;
  const at = request.repliedId === undefined ? -1 : log.findIndex((entry) => entry.id === request.repliedId);
  const picked = request.recap
    ? at >= 0
      ? log.slice(Math.max(0, at - limits.recapBeforeReplied))
      : log.filter((entry) => entry.atMs >= request.atMs - limits.recapWindowMs)
    : at >= 0
      ? [...log.slice(Math.max(0, at - limits.beforeReplied), at + 1), ...log.slice(at + 1).slice(-limits.afterReplied)]
      : log.filter((entry) => entry.atMs >= request.atMs - limits.unrepliedWindowMs).slice(-limits.unrepliedLines);
  const { askerId } = request;
  return fitToBudget(picked.map((entry) => ({
    from: entry.from,
    text: entry.text,
    at: chatStamp(entry.atMs),
    ...(askerId !== undefined && entry.fromId === askerId ? { asker: true as const } : {}),
    ...(at >= 0 && entry.id === request.repliedId ? { replied: true as const } : {}),
  })), request.recap ? limits.recapCharsMax : limits.contextCharsMax);
}
