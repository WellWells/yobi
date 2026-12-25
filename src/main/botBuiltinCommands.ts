import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DEFAULT_AGENT_ASK_TTL_MINUTES, isByokTargetUrl, providerFromUrl } from '../shared/types';
import type {
  AgentChatLine, AgentReplyContext, AgentRunState, AnswerVideoList, BotPageForward, BotPlatform, BotRunKind, PlaceCard, QueueTaskItem,
} from '../shared/types';
import type { MemoryNote } from '../shared/userMemory';
import { config } from './config';
import { executeAgentRun } from './chat/agentCommand';
import { withoutKbLinks } from '../shared/knowledgeBase';
import { runSearchCommand } from './chat/searchCommand';
import { runImageCommand } from './chat/imageCommand';
import type { ImageRunOutcome } from './chat/imageCommand';
import { parseImageRequest, pictureIsWholeJob } from '../shared/imageRequest';
import type { ImageProvider } from '../shared/imageRequest';
import type { AgentRunOutcome, AgentRunRequest, AgentRunWatch } from './chat/agentCommand';
import type { SearchRunOutcome } from './chat/searchCommand';
import { getBotConversation, markBotConversationOthersText, setBotConversation } from './botConversations';
import { botConversationFileLabel } from './botConversationLabel';
import { abortRun, applyAnswer, loadRunState, runHasEnded } from './flow/agent/agentRunStore';
import { sendLog } from './helpers';
import { t } from './i18n';
import { getProviderLabel } from './providers';
import type { FlowManager } from './flow';
import { botChatMemoryResolver } from './chat/agentMemory';
import { withMemoryNotes } from './memory';
import {
  applyBotRunGrants, botAccessDeniedText, botChatApprovesConnectorChanges, botChatFlowBuilder, botChatReadsAnywhere, botChatRights,
} from './botPermissions';
import { grantedRunScope } from './botPermissions/runScope';
import type { GrantedRunScope, RunApprovals } from './botPermissions/runScope';
import { othersTextApprovals, othersTextRights, runCarriesOthersText } from './botPermissions/othersText';
import { parseBotChatKey } from './memory/memoryContext';
import { discloseBotConnectors, rememberBotConnectors } from './botConnectorScope';
import { builtinCommandGrant, rightsAllowBuiltin } from '../shared/botPermissions';
import { beginBotWork, isCurrentConversation, mayStillChat, type BotWork, type BotWorkCheck } from './botChat/botWork';
import { changesText, endedText, needsOfApproval, needsOfRun, runUntilEnded, withdrawnConnectors } from './botRunWork';
import { withConnectorGate } from './mcp/connectorGate';

type Strings = Record<string, string>;

export interface BotBuiltinDeps {
  getFlowManager: () => FlowManager | null;
  getStrings: () => Strings;
}

export interface BotBuiltinRunResult {
  inlineLyrics?: true;
  ok: boolean;
  text: string;
  title: string;
  savedFileName: string;
  providerLabel: string;
  elapsedSeconds: string;
  awaitingAnswer: boolean;
  verbatim?: boolean;
  question?: { runId: string; text: string; choices: string[] };
  files?: string[];
  documents?: string[];
  pageForward?: BotPageForward;
  placeCard?: PlaceCard;
  videoList?: AnswerVideoList;
  pictureUrls?: string[];
  leadPhotos?: string[];
  memoryNotes?: MemoryNote[];
  ended?: { changed: boolean };
  changes?: string;
}

export function withAnswerFiles(result: BotBuiltinRunResult): { files?: string[] } {
  const files = [...(result.files ?? []), ...(result.documents ?? [])];
  return files.length > 0 ? { files } : {};
}

export interface BotMessageSent {
  messageId?: number;
  sentAt?: number;
}

export interface AgentAskShown {
  messageId?: number;
  numbered: boolean;
}

interface PendingAsk {
  runId: string;
  expiresAt: number;
  askedAt: number;
  shownMessageId?: number;
  numbered: boolean;
  change?: BotWork;
}

const pendingAsks = new Map<string, PendingAsk>();

function sentAfterAsk(pending: PendingAsk, sent: BotMessageSent): boolean {
  if (sent.messageId !== undefined) return pending.shownMessageId !== undefined && sent.messageId > pending.shownMessageId;
  return sent.sentAt === undefined || sent.sentAt > pending.askedAt;
}

export function botChatKey(platform: BotPlatform, chatId: string, userId: string): string {
  return `${platform}:${chatId}:${userId}`;
}

function askTtlMs(): number {
  const minutes = config.builtinCommands?.askTtlMinutes ?? DEFAULT_AGENT_ASK_TTL_MINUTES;
  return minutes * 60_000;
}

export function takePendingAgentAnswer(chatKey: string): { runId: string; numbered: boolean } | null {
  const pending = pendingAsks.get(chatKey);
  if (!pending) return null;
  clearPendingAgentAsk(chatKey);
  return pending.expiresAt > Date.now() ? { runId: pending.runId, numbered: pending.numbered } : null;
}

export function clearPendingAgentAsk(chatKey: string): void {
  pendingAsks.get(chatKey)?.change?.finish();
  pendingAsks.delete(chatKey);
}

export function pendingAgentAskRunId(chatKey: string): string | null {
  const pending = pendingAsks.get(chatKey);
  if (!pending) return null;
  if (pending.expiresAt > Date.now()) return pending.runId;
  clearPendingAgentAsk(chatKey);
  return null;
}

export function hasPendingAgentAsk(chatKey: string, sent?: BotMessageSent): boolean {
  if (pendingAgentAskRunId(chatKey) === null) return false;
  const pending = pendingAsks.get(chatKey);
  return !sent || !pending || sentAfterAsk(pending, sent);
}

export function markAgentAskShown(chatKey: string, shown: AgentAskShown): void {
  const pending = pendingAsks.get(chatKey);
  if (!pending) return;
  pending.numbered = shown.numbered;
  if (shown.messageId !== undefined) pending.shownMessageId = shown.messageId;
}

export function markAgentAskDelivered(chatKey: string): void {
  const pending = pendingAsks.get(chatKey);
  if (pending) pending.askedAt = Date.now();
}

export function rememberPendingAsk(chatKey: string, runId: string, changeNeeds?: BotWorkCheck): void {
  clearPendingAgentAsk(chatKey);
  const now = Date.now();
  const pending: PendingAsk = { runId, expiresAt: now + askTtlMs(), askedAt: now, numbered: true };
  pendingAsks.set(chatKey, pending);
  if (!changeNeeds) return;
  pending.change = beginBotWork(chatKey, changeNeeds);
  pending.change.signal.addEventListener('abort', () => {
    if (pendingAsks.get(chatKey) === pending) clearPendingAgentAsk(chatKey);
  }, { once: true });
}

export function newConversationLabel(chatKey: string): Promise<string> {
  return botConversationFileLabel(chatKey).catch(() => '');
}

function chatVideoList(list: AnswerVideoList, notes: readonly MemoryNote[], strings: Strings): AnswerVideoList {
  return {
    ...list,
    before: withMemoryNotes(withoutKbLinks(list.before), notes, (key, vars) => t(strings, key, vars)).trim(),
    text: withoutKbLinks(list.text),
    plain: withoutKbLinks(list.plain),
  };
}

interface AskedIn {
  chatKey: string;
  conversation: number;
}

function goOnWith({ chatKey, conversation }: AskedIn, filePath: string | undefined, othersText = false): void {
  if (!filePath || !isCurrentConversation(chatKey, conversation)) return;
  void setBotConversation(chatKey, filePath, ...(othersText ? [true] as const : []));
}

async function toResult(
  outcome: AgentRunOutcome | SearchRunOutcome,
  targetUrl: string,
  strings: Strings,
  startedAt: number,
  asked: AskedIn,
  othersText = false,
  changeNeeds?: BotWorkCheck,
): Promise<BotBuiltinRunResult> {
  const elapsedSeconds = ((Date.now() - startedAt) / 1_000).toFixed(1);
  const providerLabel = getProviderLabel(targetUrl);
  const inlineLyrics = 'inlineLyrics' in outcome && outcome.inlineLyrics === true;
  const rawAnswer = outcome.answer?.trim() ?? '';
  const answer = inlineLyrics ? rawAnswer : withoutKbLinks(rawAnswer);

  if (!outcome.success || !answer) {
    if (othersText && outcome.filePath) void markBotConversationOthersText(asked.chatKey, outcome.filePath);
    return {
      ok: false,
      text: outcome.error?.trim() || t(strings, 'bot.builtin.failed'),
      title: '',
      savedFileName: '',
      providerLabel,
      elapsedSeconds,
      awaitingAnswer: false,
    };
  }

  const question = 'question' in outcome ? outcome.question : undefined;
  const runId = 'runId' in outcome ? outcome.runId : undefined;
  const awaitingAnswer = Boolean(question && runId);
  if (question && runId) {
    rememberPendingAsk(asked.chatKey, runId, 'shellApproval' in outcome && outcome.shellApproval ? changeNeeds : undefined);
  }
  goOnWith(asked, outcome.filePath, othersText);

  const memoryNotes = 'memoryNotes' in outcome ? outcome.memoryNotes ?? [] : [];
  const choices = 'choices' in outcome ? outcome.choices ?? [] : [];
  const files = !awaitingAnswer && 'files' in outcome ? outcome.files ?? [] : [];
  const documents = !awaitingAnswer && 'documents' in outcome ? outcome.documents ?? [] : [];
  if (documents.length > 0) await (await import('./convert/imageTools')).keepAsMade(documents);
  const leadPhotos = !awaitingAnswer && 'leadPhotos' in outcome ? outcome.leadPhotos ?? [] : [];

  return {
    ok: true,
    text: awaitingAnswer
      ? `${answer}\n\n${t(strings, 'bot.builtin.answerHint')}`
      : withMemoryNotes(answer, memoryNotes, (key, vars) => t(strings, key, vars)),
    title: outcome.title ?? '',
    savedFileName: outcome.filePath ? path.basename(outcome.filePath) : '',
    providerLabel,
    elapsedSeconds,
    awaitingAnswer,
    ...(inlineLyrics && !awaitingAnswer ? { inlineLyrics: true } : {}),
    ...(awaitingAnswer && 'shellApproval' in outcome && outcome.shellApproval ? { verbatim: true } : {}),
    ...(awaitingAnswer && question && runId && choices.length > 0 ? { question: { runId, text: question, choices } } : {}),
    ...(files.length > 0 ? { files } : {}),
    ...(documents.length > 0 ? { documents } : {}),
    ...('pageForward' in outcome && outcome.pageForward ? { pageForward: outcome.pageForward } : {}),
    ...('placeCard' in outcome && outcome.placeCard ? { placeCard: outcome.placeCard } : {}),
    ...(!awaitingAnswer && 'videoList' in outcome && outcome.videoList ? { videoList: chatVideoList(outcome.videoList, memoryNotes, strings) } : {}),
    ...('pictureUrls' in outcome && outcome.pictureUrls?.length ? { pictureUrls: outcome.pictureUrls } : {}),
    ...(leadPhotos.length > 0 ? { leadPhotos } : {}),
    ...(!awaitingAnswer && memoryNotes.length > 0 ? { memoryNotes: [...memoryNotes] } : {}),
  };
}

function modelCommandPainter(targetUrl: string): ImageProvider | null {
  const url = targetUrl.trim();
  if (!url || isByokTargetUrl(url)) return null;
  const provider = providerFromUrl(url);
  return provider === 'chatgpt' || provider === 'gemini' ? provider : null;
}

function imageResult(outcome: ImageRunOutcome, strings: Strings, startedAt: number, asked: AskedIn): BotBuiltinRunResult {
  const elapsedSeconds = ((Date.now() - startedAt) / 1_000).toFixed(1);
  const base = { title: '', savedFileName: '', providerLabel: outcome.providerLabel, elapsedSeconds, awaitingAnswer: false };
  if (!outcome.success) return { ...base, ok: false, text: outcome.error?.trim() || t(strings, 'bot.builtin.failed') };
  goOnWith(asked, outcome.filePath);
  return {
    ...base,
    ok: true,
    text: outcome.answer ?? '',
    title: outcome.title ?? '',
    savedFileName: outcome.filePath ? path.basename(outcome.filePath) : '',
    ...(outcome.files?.length ? { files: outcome.files } : {}),
  };
}

async function botChatApprovals(chatKey: string, othersText: boolean): Promise<RunApprovals> {
  const [connectorChanges, builder, readAnywhere] = await Promise.all([
    botChatApprovesConnectorChanges(chatKey), botChatFlowBuilder(chatKey), botChatReadsAnywhere(chatKey),
  ]);
  const parsed = parseBotChatKey(chatKey);
  return othersTextApprovals<RunApprovals>({
    connectorChanges,
    flows: builder && parsed ? { owner: builder.owner, requester: { platform: parsed.platform, userId: parsed.userId } } : null,
    readAnywhere,
  }, othersText);
}

const SENDS_FILES: Readonly<Record<BotPlatform, boolean>> = {
  telegram: true,
  line: false,
  discord: true,
  slack: true,
  lineSelf: true,
};

function botRunScope(state: AgentRunState, approvals: RunApprovals, chatKey: string): GrantedRunScope & Pick<AgentRunRequest, 'bot'> {
  const platform = parseBotChatKey(chatKey)?.platform;
  return {
    ...grantedRunScope(state, approvals, platform ? SENDS_FILES[platform] : false),
    ...(platform ? { bot: platform } : {}),
  };
}

function deniedResult(targetUrl: string, text: string): BotBuiltinRunResult {
  return {
    ok: false,
    text,
    title: '',
    savedFileName: '',
    providerLabel: getProviderLabel(targetUrl),
    elapsedSeconds: '0.0',
    awaitingAnswer: false,
  };
}

export interface BotBuiltinRunRequest {
  key: BotRunKind;
  input: string;
  targetUrl: string;
  chatKey: string;
  conversation?: number;
  onProgressText?: (text: string) => void;
  watch?: AgentRunWatch;
  replyTo?: AgentReplyContext;
  recentChat?: AgentChatLine[];
  chatRecap?: true;
  modelNamed?: true;
  attachments?: string[];
}

export function promptWithReply(input: string, replyTo: AgentReplyContext | undefined): string {
  const text = replyTo?.text.trim() ?? '';
  if (!text) return input;
  const name = replyTo?.from.replace(/\s+/g, ' ').trim() ?? '';
  const quoted = text.split(/\r?\n/).map((line) => (line.trim() ? `> ${line}` : '>'));
  return [input, '', ...(name ? [`> **${name}**`] : []), ...quoted].join('\n');
}

function endedResult(work: BotWork, targetUrl: string, strings: Strings, run?: Parameters<typeof endedText>[2]): BotBuiltinRunResult | null {
  const ended = endedText(work, strings, run);
  return ended && { ...deniedResult(targetUrl, ended.text), ok: true, ended: { changed: ended.changed } };
}

function runAgentAsWork(
  work: BotWork,
  flowManager: FlowManager | undefined,
  request: AgentRunRequest,
  approvals: RunApprovals,
): Promise<AgentRunOutcome | null> {
  const { state } = request;
  work.needs(needsOfRun(state, approvals));
  return runUntilEnded(
    work,
    flowManager,
    (item) => item.agentRunId === state.runId,
    () => withConnectorGate(withdrawnConnectors(work, state), () => executeAgentRun({ flowManager, getMainWin: () => null }, request)),
    () => { abortRun(state.runId); },
  );
}

export async function runBotBuiltinCommand(
  deps: BotBuiltinDeps,
  request: BotBuiltinRunRequest,
): Promise<BotBuiltinRunResult> {
  const work = beginBotWork(request.chatKey);
  try {
    return await runRequest(deps, request, work);
  } finally {
    work.finish();
  }
}

async function runRequest(deps: BotBuiltinDeps, request: BotBuiltinRunRequest, work: BotWork): Promise<BotBuiltinRunResult> {
  const strings = deps.getStrings();
  const flowManager = deps.getFlowManager() ?? undefined;
  const targetUrl = request.targetUrl.trim() || config.targetUrl;
  const startedAt = Date.now();

  const granted = await botChatRights(request.chatKey);
  if (!granted.chat) {
    sendLog(`[bot] ${request.key} refused for ${request.chatKey}: may not use the bot here`);
    return deniedResult(targetUrl, t(strings, 'bot.builtin.failed'));
  }
  if (request.key !== 'agent' && !rightsAllowBuiltin(granted, request.key)) {
    sendLog(`[bot] /${request.key} refused for ${request.chatKey}: not granted`);
    return deniedResult(targetUrl, botAccessDeniedText(strings, builtinCommandGrant(request.key)));
  }

  clearPendingAgentAsk(request.chatKey);

  const asked: AskedIn = { chatKey: request.chatKey, conversation: request.conversation ?? work.conversation };
  const conversationPath = await getBotConversation(request.chatKey);
  const fileLabel = conversationPath ? '' : await newConversationLabel(request.chatKey);
  const othersText = request.key === 'agent' && await runCarriesOthersText(request.chatKey, request, conversationPath);
  const rights = othersTextRights(granted, othersText);

  const clientToken = randomUUID();
  const isQueued = (item: QueueTaskItem): boolean => item.clientToken === clientToken;

  if (request.key === 'search') {
    work.needs((now) => mayStillChat(now) && rightsAllowBuiltin(now.rights, 'search'));
    const outcome = await runUntilEnded(work, flowManager, isQueued, () => runSearchCommand(flowManager, {
      query: request.input,
      strings,
      targetUrl,
      origin: 'bot',
      clientToken,
      signal: work.signal,
      ...(conversationPath ? { conversationPath } : { fileLabel }),
      ...(request.onProgressText ? { onProgressText: request.onProgressText } : {}),
    }));
    return endedResult(work, targetUrl, strings)
      ?? toResult(outcome!, targetUrl, strings, startedAt, asked);
  }

  const now = new Date().toISOString();
  const state: AgentRunState = {
    runId: randomUUID(),
    goal: request.input,
    providerUrl: targetUrl,
    ...(conversationPath ? { conversationPath } : {}),
    ...(request.replyTo ? { replyTo: request.replyTo } : {}),
    ...(request.recentChat?.length ? { recentChat: request.recentChat } : {}),
    ...(request.chatRecap ? { chatRecap: true as const } : {}),
    ...(request.attachments?.length ? { attachments: [...request.attachments] } : {}),
    botScope: rights.agent ? 'agent' : 'chat',
    status: 'running',
    turns: [],
    createdAt: now,
    updatedAt: now,
  };
  const grants = applyBotRunGrants(state, rights, false);
  const disclosed = await discloseBotConnectors(request.input, conversationPath ?? undefined, grants.connectors);

  if (
    request.key === 'agent' && rights.web && !request.replyTo && !request.chatRecap && !request.attachments?.length
    && pictureIsWholeJob(request.input, disclosed.named.length > 0) && parseImageRequest(request.input)
  ) {
    const painter = request.modelNamed ? modelCommandPainter(request.targetUrl) : null;
    work.needs((now) => mayStillChat(now) && now.rights.web);
    const outcome = await runUntilEnded(work, flowManager, isQueued, () => runImageCommand(flowManager, {
      prompt: request.input,
      ...(painter ? { provider: painter } : {}),
      strings,
      origin: 'bot',
      clientToken,
      signal: work.signal,
      ...(conversationPath ? { conversationPath } : { fileLabel }),
    }));
    return endedResult(work, targetUrl, strings) ?? imageResult(outcome!, strings, startedAt, asked);
  }

  if (disclosed.ids.length > 0) state.mcpServerIds = disclosed.ids;
  if (disclosed.withheld.length > 0) state.withheldConnectors = disclosed.withheld;
  const approvals = await botChatApprovals(request.chatKey, othersText);
  const outcome = await runAgentAsWork(work, flowManager, {
    state,
    strings,
    ...(request.replyTo ? { deliveredPrompt: promptWithReply(request.input, request.replyTo) } : {}),
    origin: 'bot',
    ...(request.modelNamed ? { modelNamed: true } : {}),
    videoListButtons: rights.download,
    memory: othersText ? { surface: 'bot' } : botChatMemoryResolver(request.chatKey),
    ...botRunScope(state, approvals, request.chatKey),
    ...(fileLabel ? { fileLabel } : {}),
    ...(request.onProgressText ? { onProgressText: request.onProgressText } : {}),
    ...(request.watch ? { watch: request.watch } : {}),
  }, approvals);
  return agentResult(work, outcome, state, approvals, strings, startedAt, asked, othersText, disclosed.remember);
}

async function agentResult(
  work: BotWork,
  outcome: AgentRunOutcome | null,
  state: AgentRunState,
  approvals: RunApprovals,
  strings: Strings,
  startedAt: number,
  asked: AskedIn,
  othersText: boolean,
  remember?: Awaited<ReturnType<typeof discloseBotConnectors>>['remember'],
): Promise<BotBuiltinRunResult> {
  if (remember && outcome?.filePath) await rememberBotConnectors(outcome.filePath, remember);
  const changes = changesText(outcome, state, strings);
  const ended = endedResult(work, state.providerUrl, strings, { outcome, state })
    ?? (outcome?.question && !isCurrentConversation(asked.chatKey, asked.conversation)
      ? { ...deniedResult(state.providerUrl, changes ?? t(strings, 'agent.error.cancelled')), ok: true, ended: { changed: changes !== undefined } }
      : null);
  if (!ended) {
    const result = await toResult(outcome!, state.providerUrl, strings, startedAt, asked, othersText, needsOfApproval(state, approvals));
    return changes ? { ...result, changes } : result;
  }
  if (othersText && outcome?.filePath) void markBotConversationOthersText(asked.chatKey, outcome.filePath);
  return ended;
}

interface BotAgentAnswer {
  runId: string;
  answer: string;
  chatKey: string;
  numbered?: boolean;
  onProgressText?: (text: string) => void;
  watch?: AgentRunWatch;
}

export async function resumeBotAgentAsk(deps: BotBuiltinDeps, params: BotAgentAnswer): Promise<BotBuiltinRunResult | null> {
  const work = beginBotWork(params.chatKey);
  try {
    return await resumeRun(deps, params, work);
  } finally {
    work.finish();
  }
}

async function resumeRun(deps: BotBuiltinDeps, params: BotAgentAnswer, work: BotWork): Promise<BotBuiltinRunResult | null> {
  const strings = deps.getStrings();
  const state = await loadRunState(params.runId);
  if (!state || runHasEnded(state) || state.phone) {
    sendLog(`[bot] agent run ${params.runId} is no longer resumable`);
    return null;
  }

  const othersText = await runCarriesOthersText(params.chatKey, state, state.conversationPath);
  const rights = othersTextRights(await botChatRights(params.chatKey), othersText);
  if (!rights.chat) {
    sendLog(`[bot] agent run ${params.runId} not resumed: ${params.chatKey} may no longer use the bot here`);
    return deniedResult(state.providerUrl, t(strings, 'bot.builtin.failed'));
  }
  if (state.botScope === 'agent' && !rights.agent) {
    sendLog(`[bot] agent run ${params.runId} resumes on the chat scope: the agent grant is gone`);
    state.botScope = 'chat';
  }

  const answer = params.answer.trim();
  const resumeFrom = applyAnswer(state.turns, answer, { numbered: params.numbered ?? true });
  state.turns = resumeFrom;
  state.reply = { text: answer || state.goal, files: 0 };
  state.status = 'running';
  state.error = undefined;
  state.updatedAt = new Date().toISOString();
  applyBotRunGrants(state, rights, true);

  const startedAt = Date.now();
  const approvals = await botChatApprovals(params.chatKey, othersText);
  const outcome = await runAgentAsWork(work, deps.getFlowManager() ?? undefined, {
    state,
    resumeFrom,
    strings,
    origin: 'bot',
    videoListButtons: rights.download,
    memory: othersText ? { surface: 'bot' } : botChatMemoryResolver(params.chatKey),
    ...botRunScope(state, approvals, params.chatKey),
    ...(params.onProgressText ? { onProgressText: params.onProgressText } : {}),
    ...(params.watch ? { watch: params.watch } : {}),
  }, approvals);
  return agentResult(work, outcome, state, approvals, strings, startedAt, { chatKey: params.chatKey, conversation: work.conversation }, othersText);
}
