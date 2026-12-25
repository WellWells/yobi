import type { ActionForm, FormEdits, FormText } from '../../../shared/actionForm';
import { clipLine } from '../../../shared/textBudget';
import type { BotPlatform } from '../../../shared/types';
import type { ApprovedFacts } from '../../mcp/approvedFacts';
import type { McpCallAccess, McpTool } from '../../mcp/mcpTypes';
import { maskSecrets } from './secretMask';

export type ToolRisk = 'read' | 'reversible' | 'mutating' | 'external' | 'destructive';

export type ActionBoundary = 'draft' | 'modify' | 'send' | 'delete';

export const ACTION_BOUNDARIES: readonly ActionBoundary[] = ['draft', 'modify', 'send', 'delete'];

export type ActionOutcome = 'succeeded' | 'claimed' | 'review_opened' | 'partial' | 'failed' | 'uncertain';

export type FailureClass = 'not_found' | 'invalid_args' | 'permission' | 'unavailable' | 'transient' | 'unknown';

export type ConfirmPolicy = 'never' | 'ask' | 'always';

export type Args = Record<string, unknown>;

export interface OutcomeNotice {
  key: string;
  vars: Record<string, string>;
  modelVars?: Record<string, string>;
}

export interface InterpretedResult {
  outcome: ActionOutcome;
  failure?: FailureClass;
  summary: string;
  notice?: OutcomeNotice;
}

export type VerificationStatus = 'verified' | 'not_found' | 'unavailable';

export interface VerificationResult {
  status: VerificationStatus;
  evidence: string;
  notice?: OutcomeNotice;
}

export interface GateReason {
  code: string;
  message: string;
  choices?: string[];
}

export interface DescribedRow {
  key: 'action' | 'account' | 'target' | 'recipients' | 'subject' | 'encryption' | 'sensitive' | 'replyTo' | 'mentions' | 'previous' | 'content' | 'people' | 'source' | 'items' | 'photos' | 'settings'
    | 'event' | 'title' | 'when' | 'location' | 'notes' | 'calendar';
  value: string;
  valueKey?: string;
  vars?: Record<string, string>;
}

export interface Fact {
  kind: string;
  key: string;
  fields: Record<string, string>;
  source: 'runtime' | 'tool';
}

export type ReadCaller = (tool: string, args: Args) => Promise<{ text: string; isError: boolean }>;

export interface ContractCheck {
  reasons: GateReason[];
  needs?: { tool: string; args: Args }[];
}

export interface LedgerView {
  facts: (kind: string) => Fact[];
  fact: (kind: string, key: string) => Fact | undefined;
  hasValue: (value: string) => boolean;
  userWords: string;
}

export interface FormContext {
  ledger: LedgerView;
  read: ReadCaller;
  caller: ToolCaller;
}

export type EditedCall =
  | { args: Args; typed?: string[]; facts?: ApprovedFacts }
  | { errors: Record<string, FormText> };

export interface StandsFor { id: string; facts?: ApprovedFacts }

export interface ToolContract {
  risk: (args: Args) => ToolRisk;
  boundary: (args: Args) => ActionBoundary | null;
  confirm: (args: Args) => ConfirmPolicy;
  interpret: (text: string, isError: boolean, args: Args, ledger: LedgerView) => InterpretedResult;
  targetKey?: (args: Args) => string | null;
  check?: (args: Args, ledger: LedgerView) => ContractCheck;
  describe?: (args: Args, ledger: LedgerView) => DescribedRow[];
  effects?: (args: Args, caller: ToolCaller) => Promise<DescribedRow[]>;
  extractFacts?: (args: Args, text: string) => Fact[];
  compose?: (args: Args, context: FormContext) => Promise<ActionForm | null>;
  applyEdits?: (args: Args, edits: FormEdits, form: ActionForm, context: FormContext) => Promise<EditedCall>;
  standsFor?: (args: Args, context: FormContext) => Promise<StandsFor | null>;
  verify?: (args: Args, at: string, ledger: LedgerView, read: ReadCaller, result?: string) => Promise<VerificationResult>;
  label?: (args: Args, ledger: LedgerView) => string;
  titleKey?: string;
  precheck?: (args: Args, caller: ToolCaller) => Promise<string | null>;
  readArgs?: (args: Args, ledger: LedgerView) => { args: Args; note: string } | null;
  userFinishes?: string;
}

export interface ToolCaller {
  bot?: BotPlatform;
  phone?: true;
  access?: McpCallAccess;
}

const DESTRUCTIVE_VERBS = new Set(['delete', 'del', 'remove', 'clear', 'drop', 'purge', 'empty', 'destroy', 'revoke']);
const EXTERNAL_VERBS = new Set(['send', 'reply', 'forward', 'publish', 'share', 'invite']);
const WRITE_VERBS = new Set([
  'create', 'update', 'patch', 'delete', 'del', 'write', 'insert', 'append', 'remove',
  'move', 'archive', 'send', 'modify', 'edit', 'upload', 'duplicate', 'merge', 'comment',
  'revoke', 'cancel', 'set', 'make', 'rename', 'clear', 'drop', 'add',
]);
const READ_VERBS = new Set([
  'get', 'list', 'search', 'retrieve', 'query', 'read', 'fetch', 'find', 'view',
  'describe', 'export', 'download', 'show', 'lookup', 'count',
]);

export function nameTokens(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function isReadTool(tool: McpTool): boolean {
  const tokens = nameTokens(tool.name);
  if (tokens.some((token) => WRITE_VERBS.has(token))) return false;
  const hint = tool.annotations?.readOnlyHint;
  if (hint === true) return true;
  if (hint === false) return false;
  return tokens.some((token) => READ_VERBS.has(token));
}

export function genericRisk(tool: McpTool): ToolRisk {
  if (isReadTool(tool)) return 'read';
  const tokens = nameTokens(tool.name);
  if (tool.annotations?.destructiveHint === true || tokens.some((token) => DESTRUCTIVE_VERBS.has(token))) {
    return 'destructive';
  }
  if (tokens.some((token) => EXTERNAL_VERBS.has(token))) return 'external';
  return 'mutating';
}

export function boundaryForRisk(risk: ToolRisk): ActionBoundary | null {
  switch (risk) {
    case 'read': return null;
    case 'reversible': return 'draft';
    case 'external': return 'send';
    case 'destructive': return 'delete';
    default: return 'modify';
  }
}

export function riskLabel(risk: ToolRisk): string {
  switch (risk) {
    case 'read': return 'read';
    case 'reversible': return 'draft';
    case 'external': return 'send';
    case 'destructive': return 'delete';
    default: return 'write';
  }
}

export function confirmForRisk(risk: ToolRisk): ConfirmPolicy {
  if (risk === 'read') return 'never';
  return risk === 'external' || risk === 'destructive' ? 'always' : 'ask';
}

export function classifyFailure(text: string): FailureClass {
  if (/not found|no matching|does not exist|unknown (message|id|identity)|no such/i.test(text)) return 'not_found';
  if (/permission|forbidden|restricted|not allowed|blocks skipReview|unauthori[sz]ed|denied/i.test(text)) return 'permission';
  if (/\b(invalid|validation|unrecognized|malformed)\b|missing required/i.test(text)) return 'invalid_args';
  if (/not running|unavailable|not connected/i.test(text)) return 'unavailable';
  if (/time(d)? ?out|rate limit|temporar|ECONN|\b50[23]\b|\b429\b/i.test(text)) return 'transient';
  return 'unknown';
}

function skipLeadingNotes(text: string): string {
  if (text.startsWith('{') || text.startsWith('[')) return text;
  const at = text.search(/\n[[{]/);
  return at < 0 ? text : text.slice(at + 1);
}

export function parseJsonValue(text: string): unknown {
  const trimmed = skipLeadingNotes(text.trim());
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    return undefined;
  }
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function sentenceIn(obj: Record<string, unknown>): string {
  const said = [obj.message, asRecord(obj.error)?.message, obj.error].find((value) => typeof value === 'string' && value.trim() !== '');
  return typeof said === 'string' ? said.trim() : '';
}

export function failureWords(text: string): string {
  const obj = asRecord(parseJsonValue(text));
  return (obj && sentenceIn(obj)) || text;
}

const UNSTATED_FAILURE = 'the tool reported a failure';

export function embeddedError(text: string): string | null {
  const obj = asRecord(parseJsonValue(text));
  if (!obj) return null;
  const failed = obj.success === false || (typeof obj.error === 'string' && obj.error.trim() !== '');
  return failed ? sentenceIn(obj) || UNSTATED_FAILURE : null;
}

export function quotedForModel(detail: string, limit: number): string {
  return clipLine(maskSecrets(detail, false), limit);
}

export function detailNotice(key: string, tool: string, detail: string, limit: number): OutcomeNotice {
  const said = clipLine(detail, limit);
  const quoted = quotedForModel(detail, limit);
  return { key, vars: { tool, detail: said }, ...(quoted === said ? {} : { modelVars: { detail: quoted } }) };
}

export function failedResult(detail: string, tool: string): InterpretedResult {
  const words = failureWords(detail);
  const said = words !== UNSTATED_FAILURE && words.trim() !== '';
  return {
    outcome: 'failed',
    failure: classifyFailure(detail),
    summary: said ? `the tool reported an error ("${quotedForModel(words, 200)}")` : 'the tool reported an error and gave no reason',
    notice: said
      ? detailNotice('agent.outcome.failed', tool, words, 200)
      : { key: 'agent.outcome.failedNoReason', vars: { tool } },
  };
}

export function uncertainResult(detail: string, tool: string): InterpretedResult {
  return {
    outcome: 'uncertain',
    summary: `the request was sent but no answer came back ("${quotedForModel(failureWords(detail), 200)}"), so it may or may not have happened; check before sending it again`,
    notice: { key: 'agent.outcome.noAnswer', vars: { tool } },
  };
}

export type UnsentReason = 'notConnected' | 'notSent';

export const UNSENT_NOTICE_KEYS: Readonly<Record<UnsentReason, string>> = {
  notConnected: 'agent.outcome.notConnected',
  notSent: 'agent.outcome.notSent',
};

export function unsentResult(detail: string, tool: string, reason: UnsentReason): InterpretedResult {
  return { ...failedResult(detail, tool), notice: { key: UNSENT_NOTICE_KEYS[reason], vars: { tool } } };
}

export function interpretGeneric(text: string, isError: boolean, toolName: string): InterpretedResult {
  if (isError) return failedResult(text, toolName);
  const embedded = embeddedError(text);
  if (embedded) return failedResult(embedded, toolName);
  return { outcome: 'succeeded', summary: '' };
}

export function isIdLikeKey(key: string): boolean {
  return /(^|_)ids?$|[a-z]Ids?$/.test(key);
}

export function genericContract(tool: McpTool): ToolContract {
  const risk = genericRisk(tool);
  return {
    risk: () => risk,
    boundary: () => boundaryForRisk(risk),
    confirm: () => confirmForRisk(risk),
    interpret: (text, isError) => interpretGeneric(text, isError, tool.name),
  };
}
