import { randomUUID } from 'node:crypto';
import { bundledConnectorIds } from '../../shared/builtinConnectors';
import type { AgentRunState } from '../../shared/types';
import type { YobiApiKey } from '../../shared/yobiApi';
import { executeAgentRun } from '../chat/agentCommand';
import type { AgentRunOutcome } from '../chat/agentCommand';
import { loadConversation } from '../chat/conversationStore';
import { config, getHiddenSources } from '../config';
import { conversationBusyReason } from '../conversationBusy';
import type { FlowManager } from '../flow';
import { abortRun } from '../flow/agent/agentRunStore';
import { BOT_CHAT_TOOL_SCOPE } from '../flow/agent/agentTools';
import { getLangCache } from '../i18n';
import { resolveLlmDirectTarget } from '../providerCommands';
import { sendLog } from '../helpers';
import { spokenText } from './apiSpeech';

export const PHONE_CONVERSATION_IDLE_MS = 10 * 60_000;

export interface ApiQuestion {
  key: YobiApiKey;
  text: string;
  conversationPath?: string;
  spoken?: boolean;
  signal?: AbortSignal;
}

export type ApiRun = (question: ApiQuestion) => Promise<AgentRunOutcome>;

export type YobiAskFrom = 'phone' | 'program';
export type YobiAsk = (key: YobiApiKey, text: string, from: YobiAskFrom, signal?: AbortSignal) => Promise<string | null>;

interface PhoneConversation {
  path: string;
  at: number;
  end: string | null;
}

export interface ApiRunDeps {
  getFlowManager: () => FlowManager | null;
  now?: () => number;
  run?: typeof executeAgentRun;
}

export function fileLabelOf({ name }: YobiApiKey): string {
  return `api-${name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'key'}`;
}

export function createApiRun(deps: ApiRunDeps): ApiRun {
  const run = deps.run ?? executeAgentRun;
  const now = deps.now ?? Date.now;

  return async ({ key, text, conversationPath, spoken, signal }) => {
    const startedAt = now();
    const stamp = new Date(startedAt).toISOString();
    const runId = randomUUID();
    const stop = (): void => { abortRun(runId); };
    const took = (): string => `${Math.round((now() - startedAt) / 1_000)} s`;
    try {
      const { targetUrl } = resolveLlmDirectTarget({ targetUrl: config.yobiApi.targetUrl }, getHiddenSources());
      const state: AgentRunState = {
        runId,
        goal: text,
        providerUrl: targetUrl || config.targetUrl,
        ...(conversationPath ? { conversationPath } : {}),
        botScope: 'chat',
        status: 'running',
        turns: [],
        createdAt: stamp,
        updatedAt: stamp,
      };
      signal?.addEventListener('abort', stop, { once: true });
      const outcome = await run({ flowManager: deps.getFlowManager() ?? undefined, getMainWin: () => null }, {
        state,
        strings: getLangCache(),
        origin: 'bot',
        ...(spoken ? { spoken: true } : {}),
        noQuestions: true,
        toolScope: BOT_CHAT_TOOL_SCOPE,
        allowedMcpServerIds: [...bundledConnectorIds('chat'), ...bundledConnectorIds('web')],
        memory: { surface: 'bot' },
        ...(conversationPath ? {} : { fileLabel: fileLabelOf(key) }),
      });
      sendLog(`[yobi-api] ${key.name}: ${outcome.success ? 'answered' : 'failed'} after ${took()}`);
      return outcome;
    } catch (err: unknown) {
      sendLog(`⚠️ [yobi-api] ${key.name}: ${err instanceof Error ? err.message : String(err)}`);
      return { success: false };
    } finally {
      signal?.removeEventListener('abort', stop);
    }
  };
}

async function lastTurnOf(path: string): Promise<string | null> {
  const turns = (await loadConversation(path).catch(() => null))?.doc.turns ?? [];
  const last = turns.at(-1);
  return last ? JSON.stringify([turns.length, last.prompt, last.response]) : null;
}

export function createYobiAsk(run: ApiRun, now: () => number = Date.now, endOf = lastTurnOf): YobiAsk {
  const conversations = new Map<string, PhoneConversation>();

  async function ownConversation(keyId: string): Promise<string | undefined> {
    const last = conversations.get(keyId);
    if (!last?.end || now() - last.at >= PHONE_CONVERSATION_IDLE_MS) return undefined;
    const end = await endOf(last.path);
    return end === last.end && conversationBusyReason(last.path) === null ? last.path : undefined;
  }

  return async (key, text, from, signal) => {
    const spoken = from === 'phone';
    const conversationPath = spoken ? await ownConversation(key.id) : undefined;
    if (signal?.aborted) return null;
    const outcome = await run({
      key, text, ...(conversationPath ? { conversationPath } : {}), ...(spoken ? { spoken } : {}), ...(signal ? { signal } : {}),
    });
    if (spoken && outcome.filePath) conversations.set(key.id, { path: outcome.filePath, at: now(), end: await endOf(outcome.filePath) });
    const answer = outcome.answer ?? outcome.question ?? '';
    return (spoken ? spokenText(answer) : answer.trim()) || null;
  };
}
