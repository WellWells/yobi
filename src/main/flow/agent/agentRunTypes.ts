import type {
  AgentChatLine, AgentCompletion, AgentLinkedPage, AgentPendingFlow, AgentReplyContext, AgentTraceEvent, AgentTurnRecord,
  BotPlatform, FlowBuildEvent, FlowDefinition, FlowExecutionResult,
} from '../../../shared/types';
import type { RecipientDirectory } from '../../../shared/botRecipients';
import type { ConnectorRef } from '../../../shared/builtinConnectors';
import type { CitationSource } from '../../../shared/citations';
import type { ResearchProgress } from '../../../shared/researchProgress';
import type { AgentSkillEntry } from '../../agentSkills/skillStore';
import type { LegalEvidence } from '../../legalResearch/legalEvidence';
import type { FlowRef } from '../flowEdit';
import type { FlowExecutorDeps } from '../types';
import type { GoalIntent } from './actionGate';
import type { AddressRule } from './addressRule';
import type { BatchAction } from './agentBatch';
import type { AgentConfirmRequest, ShellConfirmRequest } from './agentCall';
import type { DrawImage } from './agentDrawImage';
import type { ExportFile } from './agentExportFile';
import type { FlowHold, FlowSaveRequest } from './agentFlowShared';
import type { SearchImages } from './agentImageSearch';
import type { AgentPlan } from './agentPrompts';
import type { AgentAction, AgentToolScope } from './agentTools';
import type { ActionRecord, EvidenceSnapshot } from './evidenceLedger';
import type { McpConfirmRequest } from './mcpAction';
import type { McpAction } from './mcpTools';
import type { ShellApprovalText } from './shellApproval';
import type { TrustKey } from './shellTrust';
import type { AgentWriteOutcome } from './writeOutcome';

export type AgentDecision = AgentAction | McpAction | BatchAction;

export interface CallResult {
  label: string;
  config: Record<string, string>;
  thought: string;
  doing?: string;
  observation: string;
  status: 'ok' | 'error';
  notRun?: 'limit';
  startedAt: number;
  ms: number;
  research?: ResearchProgress;
  deferred?: ShellConfirmRequest | McpConfirmRequest | FlowSaveRequest;
  write?: boolean;
  landed?: boolean;
  unsure?: boolean;
  changed?: AgentTurnRecord['changed'];
  mayRetry?: AgentTurnRecord['mayRetry'];
  answer?: string;
  partial?: boolean;
  foreign?: boolean;
  unsourced?: boolean;
}

export type AgentProgress =
  | { stage: 'thinking' }
  | { stage: 'tool'; tool: string; server?: ConnectorRef; depth?: string }
  | { stage: 'connecting'; servers: readonly ConnectorRef[] };

export interface AgentRunOptions {
  knowledgeOnly?: readonly string[];
  onProgress?: (progress: AgentProgress) => void;
  onTrace?: (event: AgentTraceEvent) => void;
  onFlowBuild?: (event: FlowBuildEvent) => void;
  onTurn?: (turn: AgentTurnRecord) => void;
  saveEvidence?: (evidence: EvidenceSnapshot) => Promise<void>;
  resumeFrom?: AgentTurnRecord[];
  resumePlan?: AgentPlan;
  conversationPath?: string;
  temporaryChat?: boolean;
  attachments?: string[];
  signal?: AbortSignal;
  userNotes?: { take: () => string[]; waiting: () => boolean };
  maxTurns?: number;
  stepBudget?: { initial: number; cap: number };
  totalBudgetMs?: number;
  queueWaitIsFree?: boolean;
  onConfirm?: (request: AgentConfirmRequest) => Promise<boolean>;
  trustedShell?: () => readonly TrustKey[];
  onShellAlwaysAllow?: (keys: readonly TrustKey[]) => void;
  onStepBudget?: (maxTurns: number) => void;
  onSaveFlow?: (flow: FlowDefinition) => Promise<FlowDefinition>;
  onReplaceFlow?: (flow: FlowDefinition) => Promise<FlowDefinition>;
  listFlows?: () => readonly FlowDefinition[];
  onRunFlow?: (flowId: string, inputs: Record<string, string>) => Promise<FlowExecutionResult>;
  conversationFlows?: readonly FlowRef[];
  recipients?: RecipientDirectory;
  flowApproval?: { hold: FlowHold; text: (request: FlowSaveRequest) => ShellApprovalText };
  pendingFlow?: AgentPendingFlow;
  onPendingFlow?: (pending: AgentPendingFlow | undefined) => void;
  onEnableFlow?: (flowId: string) => Promise<FlowDefinition | null>;
  mcpServerIds?: readonly string[];
  noConnectors?: boolean;
  allowedMcpServerIds?: readonly string[];
  deniedMcpServerIds?: readonly string[];
  leadMcpServerIds?: readonly string[];
  toolScope?: AgentToolScope;
  readOnly?: boolean;
  priorEvidence?: EvidenceSnapshot;
  priorSteps?: readonly Pick<AgentTurnRecord, 'tool' | 'config' | 'observation'>[];
  conversationAnswers?: string;
  addresses?: AddressRule;
  intent?: GoalIntent;
  onIntent?: (intent: GoalIntent) => void;
  runId?: string;
  unattended?: boolean;
  bot?: BotPlatform;
  phone?: true;
  noQuestions?: boolean;
  shellApproval?: (request: ShellConfirmRequest) => ShellApprovalText;
  connectorApproval?: (request: McpConfirmRequest) => ShellApprovalText;
  connectorApprovalServers?: readonly string[];
  userMemory?: string;
  recapRule?: string;
  currentRecap?: string;
  replyTo?: AgentReplyContext;
  recentChat?: readonly AgentChatLine[];
  chatRecap?: boolean;
  linkedPage?: AgentLinkedPage;
  withheldConnectors?: readonly string[];
  attachedFiles?: readonly string[];
  answerPrefs?: string;
  prefsReshapeAnswers?: boolean;
  answerLanguage?: string;
  doingLanguage?: string;
  rejectLatinDoing?: boolean;
  drawImage?: DrawImage;
  searchImages?: SearchImages;
  keepPictures?: (files: readonly string[]) => Promise<void>;
  keepDisplayText?: (text: string, result?: string) => void;
  keepVideoList?: (link: string) => void;
  keepDocuments?: (files: readonly string[]) => Promise<void>;
  ownFiles?: () => readonly string[];
  readAnywhere?: boolean;
  ownConversations?: () => { current?: string };
  exportFile?: ExportFile;
  skillEntries?: readonly AgentSkillEntry[];
  skillDirOf?: (name: string) => string | null;
  subagentSkills?: readonly AgentSkillEntry[];
  legalEvidence?: LegalEvidence;
  phoneChat?: boolean;
  getContextTokens?: (providerUrl: string) => Promise<number | undefined>;
  contextTokens?: number;
  treeTokens?: () => number | null;
}

export interface RunEvidence {
  actions: ActionRecord[];
  evidence: EvidenceSnapshot;
}

export type AgentRunResult =
  | ({
    kind: 'answer'; title: string; answer: string; toolCalls: number; turns: number; writes: AgentWriteOutcome;
    sources?: CitationSource[];
    completion: AgentCompletion;
  } & RunEvidence)
  | ({
    kind: 'question'; question: string; choices?: string[]; toolCalls: number; turns: number;
    shellApproval?: boolean;
  } & RunEvidence);

export type RunAgent = (
  goal: string,
  providerUrl: string,
  deps: FlowExecutorDeps,
  options?: AgentRunOptions,
) => Promise<AgentRunResult>;
