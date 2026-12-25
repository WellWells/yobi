import * as path from 'node:path';
import { AGENT_ASK_TOOL } from '../../shared/types';
import type { AgentRunState, AgentTurnRecord } from '../../shared/types';
import { AGENT_HELP_TOOL } from '../flow/agent/agentTools';
import { isChoicePick } from '../flow/agent/shellApproval';
import {
  botMemoryContext,
  memoryOnlyReply,
  parseBotChatKey,
  renderAgentMemoryBlock,
  resolveMemory,
  settleMemoryReply,
} from '../memory';
import type { MemoryAccessContext, ResolvedMemory, SettledReply, UserMemoryState } from '../memory';
import { isTempChatMode } from '../tempChat';
import type { CommandOrigin } from './commandOrigin';
import { yobiJustAsked } from './justAsked';

export type AgentMemoryContext = MemoryAccessContext | ((state: UserMemoryState) => MemoryAccessContext);

export interface AgentMemory extends ResolvedMemory {
  current?: (state: UserMemoryState) => MemoryAccessContext;
}

export function botChatMemoryResolver(chatKey: string): (state: UserMemoryState) => MemoryAccessContext {
  const parsed = parseBotChatKey(chatKey);
  return (state) => (parsed ? botMemoryContext(state, parsed.platform, parsed.chatId, parsed.userId) : { surface: 'bot' });
}

export async function resolveAgentMemory(origin: CommandOrigin, ctx: AgentMemoryContext | undefined): Promise<AgentMemory> {
  if (typeof ctx === 'function') return { ...(await resolveMemory(ctx)), current: ctx };
  if (ctx) return resolveMemory(ctx);
  return resolveMemory(origin === 'bot' ? { surface: 'bot' } : { surface: 'app', temporary: isTempChatMode() });
}

export function agentMemoryBlock(memory: ResolvedMemory): string {
  return memory.access === 'readWrite' ? renderAgentMemoryBlock(memory.entries) : '';
}

export function agentReadOutsideContent(turns: readonly AgentTurnRecord[], attachments: readonly string[] = []): boolean {
  return attachments.length > 0 || turns.some((turn) => turn.tool !== AGENT_ASK_TOOL && turn.tool !== AGENT_HELP_TOOL);
}

export function agentUserWords(state: AgentRunState): string {
  return [state.goal, ...typedAnswers(state)].join('\n');
}

function typedAnswers(state: AgentRunState): string[] {
  return state.turns
    .filter((turn) => turn.tool === AGENT_ASK_TOOL && turn.observation && !isChoicePick(turn))
    .map((turn) => turn.observation);
}

export function settleAgentMemory(
  answer: string,
  memory: AgentMemory,
  state: AgentRunState,
  origin: CommandOrigin,
  translate: (key: string) => string,
): Promise<SettledReply> {
  if (memory.access !== 'readWrite') return Promise.resolve({ text: answer, notes: [] });
  return settleMemoryReply(answer, {
    access: memory.access,
    ...(memory.current ? { currentContext: memory.current } : {}),
    source: origin === 'bot' ? 'bot' : 'agent',
    tainted: agentReadOutsideContent(state.turns, state.attachments),
    userText: agentUserWords(state),
    answers: async () => [...typedAnswers(state), ...(await yobiJustAsked(state.conversationPath) ? [state.goal] : [])],
    ...(state.conversationPath ? { conversation: path.basename(state.conversationPath) } : {}),
    logPrefix: '[Agent]',
    emptyReply: (notes) => memoryOnlyReply(notes, translate),
  });
}
