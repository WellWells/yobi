import type { TurnStockChart } from './stockChart';
import type { TurnWeatherChart } from './weatherChart';
import type { TurnWidget } from './widgets/turnWidgets';
import type { ActionForm } from './actionForm';
import type { ResearchProgress } from './researchProgress';
import type { FlowDefinition, FlowButton, FlowBuildIssue } from './flowTypes';

export const AGENT_ASK_TOOL = 'ask_user';

export const AGENT_NOTE_TOOL = 'user_note';

export interface AgentCommandResult {
  success: boolean;
  error?: string;
  filePath?: string;
  question?: string;
  choices?: string[];
  runId?: string;
  mcpServerIds?: string[];
  usedWeb?: boolean;
  unreadNotes?: string[];
}

export interface AgentActionSummary {
  step: number;
  server: string;
  tool: string;
  label: string;
  at: string;
  verdict: 'ready' | 'blocked';
  reasons?: { code: string; message: string }[];
  confirmed?: 'auto' | 'approved' | 'denied';
  outcome?: string;
  summary?: string;
  verification?: { status: string; evidence: string };
}

export interface AgentSubagentStep {
  tool: string;
  param?: string;
  doing?: string;
  status?: 'ok' | 'error';
  notRun?: 'limit';
  callKey?: string;
}

export interface AgentTurnRecord {
  index: number;
  turn?: number;
  thought: string;
  doing?: string;
  subagentSteps?: AgentSubagentStep[];
  tool: string;
  config: Record<string, string>;
  callKey?: string;
  observation: string;
  status: 'ok' | 'error';
  notRun?: 'limit';
  mayRetry?: true;
  changed?: 'change' | 'touched';
  outdated?: true;
  at?: string;
  modelMs?: number;
  queuedMs?: number;
  toolMs?: number;
  research?: ResearchProgress;
}

export type AgentRunStatus = 'running' | 'failed' | 'cancelled' | 'done' | 'awaiting';

export type AgentCompletion =
  | { status: 'complete' }
  | { status: 'partial'; reason: 'unfinished' | 'limit'; missing?: string };

export interface AgentReplyContext {
  from: string;
  text: string;
  self?: boolean;
  asker?: true;
  media?: string;
}

export interface AgentChatLine {
  from: string;
  text: string;
  at?: string;
  asker?: true;
  replied?: true;
}

export interface AgentLinkedPage {
  url: string;
  title: string;
  text: string;
  truncated: boolean;
  failure?: string;
  archived?: { day: string; url: string };
}

export interface AnswerVideoList {
  before: string;
  text: string;
  plain: string;
  buttons: FlowButton[];
}

export interface AgentRunState {
  videoList?: string;
  stockCharts?: TurnStockChart[];
  weatherCharts?: TurnWeatherChart[];
  widgets?: TurnWidget[];
  pendingLyrics?: string[];
  runId: string;
  goal: string;
  providerUrl: string;
  conversationPath?: string;
  conversationId?: string;
  attachments?: string[];
  reply?: { text: string; files: number; copied?: true };
  replyTo?: AgentReplyContext;
  recentChat?: AgentChatLine[];
  chatRecap?: true;
  linkedPage?: AgentLinkedPage;
  withheldConnectors?: string[];
  workingCopies?: string[];
  mcpServerIds?: readonly string[];
  knowledgeIds?: readonly string[];
  knowledgeOnly?: true;
  knowledgeFiles?: Readonly<Record<string, readonly string[]>>;
  mcpCommandName?: string;
  web?: boolean;
  botScope?: 'chat' | 'agent';
  phone?: true;
  connectors?: 'none';
  botGrants?: { web: boolean; local: boolean; shell?: boolean; manage?: boolean; connectors: 'all' | 'none' | string[]; knowledge?: 'all' | 'none' | string[] };
  status: AgentRunStatus;
  maxTurns?: number;
  intent?: { change: string[]; content: string };
  plan?: { steps: string[]; done: number[] };
  evidence?: { facts: unknown[]; actions: AgentActionSummary[] };
  pictures?: string[];
  documents?: string[];
  flows?: { id: string; name: string }[];
  pendingFlow?: AgentPendingFlow;
  turns: AgentTurnRecord[];
  result?: { title: string; content: string; completion?: AgentCompletion };
  error?: string;
  errorDetail?: string;
  failure?: AgentRunFailureRecord;
  usage?: { input: number; output: number; exact: boolean; cached?: number };
  metricCounted?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AgentRunFailureRecord {
  kind: string;
  status?: number;
}

export interface AgentRunSummary {
  runId: string;
  goal: string;
  providerUrl: string;
  conversationPath?: string;
  status: AgentRunStatus;
  turns: number;
  updatedAt: string;
}

export type AgentStageLabel =
  | 'planning' | 'analyzing' | 'repairing'
  | 'repeated'
  | 'confirming' | 'verifying'
  | 'held'
  | 'discovering' | 'building'
  | 'indexing';

export type AgentTraceEvent =
  | { kind: 'started'; at: number }
  | { kind: 'thinking'; turn: number; provider?: string }
  | { kind: 'tool'; turn: number; tool: string; config: Record<string, string>; thought?: string; doing?: string }
  | { kind: 'plan'; steps: string[]; done: number[] }
  | { kind: 'stage'; turn: number; label: AgentStageLabel; detail?: string }
  | { kind: 'answered'; turn: number }
  | { kind: 'subagent'; turn: number; step: AgentSubagentStep; subagentStep?: number }
  | { kind: 'research'; turn: number; progress: ResearchProgress; subagentStep?: number }
  | { kind: 'observation'; turn: number; tool: string; status: 'ok' | 'error'; preview: string; notRun?: 'limit' }
  | { kind: 'synthesizing' }
  | { kind: 'done'; title: string }
  | { kind: 'question'; question: string; choices?: string[] }
  | { kind: 'failed'; error: string }
  | { kind: 'cancelled' };

export interface AgentTracePayload {
  runId: string;
  event: AgentTraceEvent;
}

export interface AgentFlowStepRef {
  label: string;
  type: string;
}

export type AgentPendingFlowHold = 'sensitive' | 'ownerData' | 'ownerActs' | 'issues';

export interface AgentPendingFlow {
  mode: 'build' | 'edit';
  flow: FlowDefinition;
  issues: FlowBuildIssue[];
  off?: AgentPendingFlowHold;
  baseUpdatedAt?: string;
  diff?: Pick<AgentFlowEditSummary, 'added' | 'removed' | 'changed' | 'renamedFrom' | 'trigger'>;
  paused?: boolean;
}

export interface AgentFlowEditSummary {
  added: AgentFlowStepRef[];
  removed: AgentFlowStepRef[];
  changed: AgentFlowStepRef[];
  renamedFrom?: string;
  trigger: boolean;
  enabled: boolean;
  paused?: boolean;
}

export interface AgentFlowRecipient {
  kind: 'name' | 'everyone' | 'sender';
  name?: string;
}

export type AgentConfirmRequestData =
  | {
    kind: 'flow'; flowName: string; stepTypes: string[]; sensitiveTypes: string[];
    edit?: AgentFlowEditSummary;
    recipients?: AgentFlowRecipient[];
    runAt?: string;
  }
  | {
    kind: 'mcp';
    serverName: string;
    action: string;
    argsPreview: string;
    summary?: string;
    rows?: AgentConfirmRow[];
    form?: ActionForm;
    allowAlways?: boolean;
    danger?: boolean;
  }
  | {
    kind: 'shell';
    command: string;
    interpreter: string;
    cwd: string;
    summary?: string;
    rows?: AgentConfirmRow[];
    alwaysFor?: string[];
    oneTimeAction?: string;
  };

export interface AgentConfirmRow {
  key: string;
  value: string;
  valueKey?: string;
  vars?: Record<string, string>;
}

export type AgentConfirmPayload = AgentConfirmRequestData & { id: string; runId?: string };

export type AgentConfirmChoice = 'approve' | 'approveAlways' | 'deny';
