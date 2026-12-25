import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { app } from 'electron';
import { AGENT_ASK_TOOL } from '../../../shared/types';
import type { AgentRunState, AgentRunSummary, AgentTurnRecord } from '../../../shared/types';
import { inWriteOrder, replaceFile, writeFileAtomic } from '../../atomicWrite';
import { conversationPathKey } from '../../conversationPaths';
import { resolveConversationPath } from '../../conversationIndex';
import { sendLog } from '../../helpers';
import { currentTempChat } from '../../tempChatScope';

const RUNS_DIRNAME = 'agent-runs';
const STALE_AFTER_MS = 7 * 24 * 60 * 60 * 1_000;

function runsDir(): string {
  return path.join(app.getPath('userData'), RUNS_DIRNAME);
}

export function sanitizeRunId(runId: string): string {
  return runId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 128) || 'run';
}

function runFile(runId: string): string {
  return path.join(runsDir(), `${sanitizeRunId(runId)}.json`);
}

export function toSummary(state: AgentRunState): AgentRunSummary {
  return {
    runId: state.runId,
    goal: state.goal,
    providerUrl: state.providerUrl,
    ...(state.conversationPath ? { conversationPath: state.conversationPath } : {}),
    status: state.status,
    turns: state.turns.length,
    updatedAt: state.updatedAt,
  };
}

export function isBotRun(state: AgentRunState): boolean {
  return state.botScope !== undefined || state.botGrants !== undefined || state.connectors === 'none';
}

export function shouldOfferOnRestart(state: AgentRunState): boolean {
  if (isBotRun(state)) return false;
  return state.status === 'running' || state.status === 'failed';
}

function isPendingAsk(turn: AgentTurnRecord): boolean {
  return turn.tool === AGENT_ASK_TOOL && turn.observation === '';
}

export interface AskShown {
  numbered: boolean;
}

function readAskChoices(turn: AgentTurnRecord): string[] {
  try {
    const choices: unknown = JSON.parse(turn.config.choices ?? '[]');
    return Array.isArray(choices) ? choices.filter((choice): choice is string => typeof choice === 'string') : [];
  } catch {
    return [];
  }
}

const UNNUMBERED_PICK_NOTE = '(typed; the choices were shown as buttons without numbers, so this number picks none of them)';

function expandChoice(turn: AgentTurnRecord, answer: string, shown: AskShown): string {
  const picked = /^\s*(\d{1,2})\s*[.)。]?\s*$/.exec(answer);
  if (!picked) return answer;
  const choices = readAskChoices(turn);
  if (choices.includes(answer.trim())) return answer;
  if (!shown.numbered) return choices.length > 0 ? `${answer.trim()} ${UNNUMBERED_PICK_NOTE}` : answer;
  const number = Number(picked[1]);
  const choice = choices[number - 1];
  return choice === undefined ? answer : `${number}. ${choice}`;
}

export function applyAnswer(turns: AgentTurnRecord[], answer: string, shown: AskShown = { numbered: true }): AgentTurnRecord[] {
  const index = turns.findIndex(isPendingAsk);
  if (index < 0) return turns.slice();
  const next = turns.slice();
  next[index] = { ...next[index], observation: expandChoice(next[index], answer, shown) };
  return next;
}

export function dropUnansweredAsk(turns: AgentTurnRecord[]): AgentTurnRecord[] {
  return turns.filter((turn) => !isPendingAsk(turn));
}

export function askedOfRun({ goal, reply, attachments = [] }: AgentRunState): { prompt: string; attachments: string[] } {
  if (!reply) return { prompt: goal, attachments };
  return { prompt: reply.text, attachments: reply.files > 0 ? attachments.slice(-reply.files) : [] };
}

export function isStale(state: AgentRunState, nowMs: number): boolean {
  const updated = Date.parse(state.updatedAt);
  return Number.isFinite(updated) && nowMs - updated > STALE_AFTER_MS;
}

function isRunState(value: unknown): value is AgentRunState {
  return (
    typeof value === 'object' && value !== null
    && typeof (value as AgentRunState).runId === 'string'
    && Array.isArray((value as AgentRunState).turns)
  );
}

export function readRunConnectors(state: AgentRunState): string[] {
  return [...new Set((state.mcpServerIds ?? []).map((id) => id.trim()).filter(Boolean))];
}

export function withSubagentSteps(turn: AgentTurnRecord): AgentTurnRecord {
  const { helperSteps: legacy, ...rest } = turn as AgentTurnRecord & { helperSteps?: AgentTurnRecord['subagentSteps'] };
  if (!legacy) return turn;
  return rest.subagentSteps ? rest : { ...rest, subagentSteps: legacy };
}

function normalizeRunState(state: AgentRunState): AgentRunState {
  const ids = readRunConnectors(state);
  const { mcpServerIds: _stored, ...rest } = state;
  return { ...rest, turns: rest.turns.map(withSubagentSteps), ...(ids.length > 0 ? { mcpServerIds: ids } : {}) };
}

export function keepWithTempChat(state: AgentRunState): void {
  currentTempChat()?.runs.set(state.runId, structuredClone(state));
}

export async function saveRunState(state: AgentRunState): Promise<void> {
  if (currentTempChat()?.runs.has(state.runId)) return keepWithTempChat(state);
  const file = runFile(state.runId);
  return inWriteOrder(file, async () => {
    await fs.mkdir(runsDir(), { recursive: true });
    await replaceFile(file, JSON.stringify(state));
  });
}

export async function loadRunState(runId: string): Promise<AgentRunState | null> {
  const ofTempChat = currentTempChat()?.runs.get(runId);
  if (ofTempChat !== undefined) return structuredClone(ofTempChat);
  try {
    const parsed = JSON.parse(await fs.readFile(runFile(runId), 'utf-8'));
    return isRunState(parsed) ? normalizeRunState(parsed) : null;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

export async function deleteRunState(runId: string): Promise<void> {
  const ofTempChat = currentTempChat()?.runs;
  if (ofTempChat?.has(runId)) return void ofTempChat.set(runId, null);
  const file = runFile(runId);
  return inWriteOrder(file, () => fs.rm(file, { force: true }));
}

async function readAllStates(): Promise<AgentRunState[]> {
  let files: string[];
  try {
    files = await fs.readdir(runsDir());
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
  const states: AgentRunState[] = [];
  for (const file of files) {
    if (!file.endsWith('.json')) continue;
    try {
      const parsed = JSON.parse(await fs.readFile(path.join(runsDir(), file), 'utf-8'));
      if (isRunState(parsed)) states.push(normalizeRunState(parsed));
      else noteUnreadable(file, 'not a run');
    } catch (err) {
      noteUnreadable(file, err instanceof Error ? err.message : String(err));
    }
  }
  return states;
}

const reportedUnreadable = new Set<string>();

function noteUnreadable(file: string, why: string): void {
  if (reportedUnreadable.has(file)) return;
  reportedUnreadable.add(file);
  sendLog(`⚠️ [Agent] run file ${file} skipped: ${why.slice(0, 200)}`);
}

export async function listResumableRuns(): Promise<AgentRunSummary[]> {
  const states = await readAllStates();
  const offered = states.filter(shouldOfferOnRestart);
  for (const state of offered) {
    if (!state.conversationPath) continue;
    const found = await resolveConversationPath({ path: state.conversationPath, id: state.conversationId });
    if (found) state.conversationPath = found;
  }
  return offered
    .map(toSummary)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function listInterruptedRuns(): Promise<AgentRunState[]> {
  const states = await readAllStates();
  return states.filter((state) => state.status === 'running' && !isBotRun(state) && !activeRuns.has(state.runId));
}

export function runHasEnded(state: AgentRunState): boolean {
  return state.status === 'done' || state.status === 'cancelled';
}

export async function cancelAwaitingRunsIn(filePaths: readonly string[], now = new Date()): Promise<number> {
  if (filePaths.length === 0) return 0;
  const gone = new Set(filePaths.map(conversationPathKey));
  const states = await readAllStates().catch((): AgentRunState[] => []);
  let cancelled = 0;
  for (const state of states) {
    if (state.status !== 'awaiting' || !state.conversationPath || activeRuns.has(state.runId)) continue;
    if (!gone.has(conversationPathKey(state.conversationPath))) continue;
    const next: AgentRunState = { ...state, status: 'cancelled', updatedAt: now.toISOString() };
    try {
      await writeFileAtomic(runFile(state.runId), JSON.stringify(next));
      cancelled += 1;
    } catch {
    }
  }
  return cancelled;
}

export async function repointRunConversations(
  moves: ReadonlyArray<{ from: string; to: string; id?: string }>,
): Promise<number> {
  if (moves.length === 0) return 0;
  const byOldPath = new Map(moves.map((move) => [conversationPathKey(move.from), move]));
  const states = await readAllStates().catch((): AgentRunState[] => []);
  let changed = 0;
  for (const state of states) {
    if (!state.conversationPath || activeRuns.has(state.runId)) continue;
    const move = byOldPath.get(conversationPathKey(state.conversationPath));
    if (!move) continue;
    const id = move.id ?? state.conversationId;
    const next: AgentRunState = { ...state, conversationPath: move.to, ...(id ? { conversationId: id } : {}) };
    try {
      await writeFileAtomic(runFile(state.runId), JSON.stringify(next));
      changed += 1;
    } catch {
    }
  }
  return changed;
}

export async function pruneOldRuns(nowMs: number): Promise<void> {
  const states = await readAllStates().catch(() => []);
  for (const state of states) {
    if (isStale(state, nowMs)) await deleteRunState(state.runId).catch(() => {});
  }
}

const activeRuns = new Map<string, AbortController>();

export function registerRun(runId: string): AbortController {
  const existing = activeRuns.get(runId);
  if (existing && !existing.signal.aborted) return existing;
  const controller = new AbortController();
  activeRuns.set(runId, controller);
  return controller;
}

export function abortRun(runId: string): boolean {
  const controller = activeRuns.get(runId);
  if (!controller || controller.signal.aborted) return false;
  controller.abort();
  return true;
}

export function unregisterRun(runId: string): void {
  activeRuns.delete(runId);
}
