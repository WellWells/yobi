import type { TokenUsage } from './tokenEstimate';
import type { FlowStepColor } from './flowStepColor';
import type { ResearchPhase } from './researchProgress';
import type { StepProgress } from './stepProgress';

export interface FlowExecutionEvent {
  flowId: string;
  name: string;
  runId?: string;
  steps?: SkillInstance[];
  outcome?: 'succeeded' | 'failed' | 'stopped';
}

export type SkillType = 'shell' | 'run' | 'js' | 'browser' | 'browser_open' | 'browser_js' | 'browser_close' | 'llm' | 'clipboard' | 'delay' | 'notify' | 'capture' | 'share' | 'bot' | 'rss' | 'stop' | 'comment' | 'scraper' | 'search' | 'research' | 'gmap_reviews' | 'line_read' | 'line_send' | 'telegram_read' | 'mcp' | 'loop' | 'end_loop' | 'if' | 'end_if' | 'on_change' | 'sysinfo' | 'http' | 'youtube' | 'youtube_subs' | 'youtube_info' | 'youtube_download' | 'sticker_store' | 'x_posts' | 'x_thread' | 'x_trends' | 'x_media' | 'ptt_board' | 'power' | 'restart_app' | 'file_write' | 'file_read' | 'file_list' | 'file_delete' | 'file_download' | 'email_send' | 'text' | 'translate' | 'stock' | 'forex' | 'weather' | 'air_quality' | 'calendar' | 'mail_fetch' | 'almanac' | 'tw_invoice' | 'app_store' | 'price_search' | 'random' | 'break' | 'continue';

export interface SkillInstance {
  id: string;
  type: SkillType;
  label: string;
  config: Record<string, string>;
  outputKey: string;
  color?: FlowStepColor;
}

export const TRIGGER_TYPES = ['hotkey', 'cron', 'manual', 'bot', 'chat', 'system', 'file', 'message'] as const;
export type TriggerType = typeof TRIGGER_TYPES[number];

export type MessageSourcePlatform = 'lineSelf' | 'telegram';
export const MESSAGE_SOURCE_PLATFORMS: readonly MessageSourcePlatform[] = ['lineSelf', 'telegram'] as const;

export const SYSTEM_EVENTS = ['signin', 'startup', 'resume', 'unlock', 'lock'] as const;
export type SystemEvent = typeof SYSTEM_EVENTS[number];
export type SystemOccurrence = Exclude<SystemEvent, 'signin'>;
export type ScheduleMode = 'interval' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'once';

export interface TriggerConfig {
  type: TriggerType;
  keys?: string;
  cronExpression?: string;
  scheduleMode?: ScheduleMode;
  intervalValue?: number;
  intervalUnit?: 'minutes' | 'hours';
  weekdays?: number[];
  scheduleHour?: number;
  scheduleMinute?: number;
  repeatWithinDay?: boolean;
  repeatEveryValue?: number;
  repeatEveryUnit?: 'minutes' | 'hours';
  endHour?: number;
  endMinute?: number;
  intervalMinuteOffset?: number;
  monthDays?: number[];
  scheduleMonth?: number;
  scheduleDay?: number;
  onceDate?: string;
  catchUpMissed?: boolean;
  deleteAfterRun?: boolean;
  botCommand?: string;
  botCommandDescription?: string;
  botInputVariable?: string;
  botAccess?: 'all' | 'users' | 'admins';
  botAllowedUserIds?: string[];
  chatCommand?: string;
  chatCommandDescription?: string;
  chatInputVariable?: string;
  systemEvent?: SystemEvent;
  watchFolder?: string;
  watchPattern?: string;
  watchSubfolders?: boolean;
  messagePlatform?: MessageSourcePlatform;
  messageChats?: string[];
  messageAccount?: string;
  messageKeyword?: string;
}

export interface SchedulePreview {
  runs: string[];
  expression: string;
  expired?: boolean;
  error?: string;
}

export type FlowVariableType =
  | 'text' | 'number' | 'select' | 'chat' | 'lineChat' | 'folder' | 'file' | 'feed' | 'url';

export const FLOW_VARIABLE_TYPES: readonly FlowVariableType[] =
  ['text', 'number', 'select', 'chat', 'lineChat', 'folder', 'file', 'feed', 'url'] as const;

export interface FlowVariableOption {
  value: string;
  label: string;
}

export interface FlowVariable {
  key: string;
  type: FlowVariableType;
  label: string;
  question?: string;
  hint?: string;
  value: string;
  required?: boolean;
  options?: FlowVariableOption[];
  min?: string;
  max?: string;
  maxItems?: string;
  multiline?: boolean;
  placeholder?: string;
  pickTarget?: 'title' | 'link' | 'list';
  pickUrlKey?: string;
  pickWriteKeys?: { title?: string; link?: string };
  hiddenInSetup?: boolean;
  platformKey?: string;
}

export interface FlowDefinition {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  trigger: TriggerConfig;
  extraTriggers?: TriggerConfig[];
  variables?: FlowVariable[];
  steps: SkillInstance[];
  createdAt: string;
  updatedAt: string;
  publicWebOnly?: boolean;
}

export const FLOW_EXPORT_TYPE = 'flow-export';
export const LEGACY_FLOW_EXPORT_TYPE = 'agentflow-export';

export type FlowStepStatus = 'pending' | 'running' | 'completed' | 'error' | 'skipped';

export type FlowStepNote = 'stopped' | 'stoppedItem' | 'aborted' | 'break' | 'continue' | 'notInLoop';

export interface FlowStepRead {
  count: number;
  won?: number;
  toCheck?: number;
  failed?: true;
}

export type FlowStepProgress = StepProgress | ResearchPhase;

export interface FlowExecutionLog {
  flowId: string;
  stepId: string;
  stepIndex: number;
  status: FlowStepStatus;
  output?: string;
  error?: string;
  displayError?: string;
  note?: FlowStepNote;
  read?: FlowStepRead;
  progress?: FlowStepProgress;
  timestamp: string;
}

export interface FlowExecutionResult {
  displayText?: string;
  flowId: string;
  runId?: string;
  success: boolean;
  outputs: Record<string, string>;
  error?: string;
  displayError?: string;
  completedSteps: number;
  totalSteps: number;
  completedAt: string;
  aborted?: boolean;
  tokenUsage?: TokenUsage;
  finalOutput?: string;
  lastLlmProvider?: string;
  titleHint?: string;
  softFailures?: number;
  softFailureError?: string;
  buttons?: FlowButton[];
  savedFiles?: string[];
  chatMedia?: string[];
  offersMp3?: boolean;
  postCard?: string;
  needsDownloadTools?: boolean;
  toAgent?: string;
}

export interface FlowButton {
  label: string;
  input: string;
  image?: string;
  url?: string;
  rowStart?: boolean;
}

export interface ChatCommandResult {
  result: FlowExecutionResult;
  filePath?: string;
}

export type FlowBuildFailureReason = 'invalid_output';

export type FlowGenerationResult =
  | { ok: true; flow: FlowDefinition }
  | { ok: false; error: string; reason?: FlowBuildFailureReason };

export interface FlowAssessment {
  skills: string[];
  trigger: TriggerType;
  outline: string[];
  gaps: string[];
  questions: string[];
  verdict: 'full' | 'partial' | 'none';
}

export type FlowAssessResult =
  | { ok: true; assessment: FlowAssessment }
  | { ok: false; error: string; reason?: FlowBuildFailureReason };

export const FLOW_BUILD_PHASES = ['understand', 'discover', 'plan', 'build', 'verify'] as const;

export type FlowBuildPhase = typeof FLOW_BUILD_PHASES[number];

export type FlowSetupNeed = 'bot' | 'email' | 'line' | 'ytdl' | 'calendar' | 'mailbox' | 'telegram';

export interface FlowBuildBlocker {
  skill: SkillType;
  need: FlowSetupNeed;
}

export type FlowBuildIssueKind =
  | 'blank'
  | 'failsoft'
  | 'setup'
  | 'recipient'
  | 'broadcast'
  | 'calendar'
  | 'tooManyRecipients'
  | 'variable'
  | 'linePc'
  | 'lineUnavailable'
  | 'shellVariable';

export interface FlowBuildIssue {
  kind: FlowBuildIssueKind;
  step: number;
  skill: SkillType;
  detail: string;
}

export interface FlowBuildReport {
  skills: SkillType[];
  steps: number;
  trigger: TriggerType;
  issues: FlowBuildIssue[];
  gaps: string[];
}

export type FlowBuildEvent =
  | { kind: 'phase'; phase: FlowBuildPhase; status: 'active' | 'done' | 'failed'; detail?: string }
  | { kind: 'provider'; label: string }
  | { kind: 'tools'; skills: SkillType[]; blocked: FlowBuildBlocker[] }
  | { kind: 'outline'; outline: string[] }
  | { kind: 'questions'; questions: string[] }
  | { kind: 'done'; report: FlowBuildReport; flowName: string }
  | {
    kind: 'failed'; phase: FlowBuildPhase; error: string; reason?: FlowBuildFailureReason;
    blocked?: FlowBuildBlocker[];
  };

export interface FlowBuildPayload {
  buildId: string;
  event: FlowBuildEvent;
}

export interface FlowClarification {
  question: string;
  answer: string;
}

export interface FlowBuildRequestPayload {
  description: string;
  buildId: string;
  answers?: FlowClarification[];
  providerUrl?: string;
}

export type FlowBuildOutcome =
  | { status: 'created'; flow: FlowDefinition; report: FlowBuildReport }
  | { status: 'questions'; questions: string[] }
  | {
    status: 'failed'; phase: FlowBuildPhase; error: string; reason?: FlowBuildFailureReason;
    blocked?: FlowBuildBlocker[];
  };
