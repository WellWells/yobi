import type { McpTool } from '../../mcp/mcpTypes';
import { ACTION_BOUNDARIES, isIdLikeKey } from './toolContracts';
import type { ActionBoundary, Args, ContractCheck, GateReason, ToolContract } from './toolContracts';
import { actionId, allActions, sentButNotFound } from './evidenceLedger';
import type { ActionRecord, EvidenceLedger } from './evidenceLedger';
import { maskSecrets } from './secretMask';

export interface GoalIntent {
  change: ActionBoundary[];
  content: 'user' | 'compose' | 'none';
}

const DEFAULT_CHANGE: readonly ActionBoundary[] = ['draft', 'modify'];

export const MAX_BLOCKED_PER_RUN = 3;

export function readIntent(json: unknown): { intent?: GoalIntent } {
  if (typeof json !== 'object' || json === null) return {};
  const raw = (json as Record<string, unknown>).intent;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.change)) return {};
  const change = [...new Set(obj.change
    .map((value) => String(value).trim().toLowerCase())
    .filter((value): value is ActionBoundary => (ACTION_BOUNDARIES as readonly string[]).includes(value)))];
  const content = obj.content === 'user' || obj.content === 'compose' ? obj.content : 'none';
  return { intent: { change, content } };
}

export function allowedBoundaries(intent: GoalIntent | null): Set<ActionBoundary> {
  const declared = intent ? intent.change : DEFAULT_CHANGE;
  const allowed = new Set<ActionBoundary>(declared);
  if (allowed.has('send')) allowed.add('draft');
  if (allowed.has('delete')) allowed.add('modify');
  return allowed;
}

const CONSENT_WORDS: ReadonlyArray<[ActionBoundary, RegExp]> = [
  ['delete', /刪除|刪掉|删除|删掉|垃圾桶|收回|撤回|\b(delete|trash|unsend)\b/i],
  ['send', /寄出|寄送|發送|发送|送出|傳送|传送|\b(send|react)\b/i],
];
const NOT_CONSENT = /不|沒|没|別|别|勿|免|否|取消|保留|無須|无须|毋須|以後|之後|下次|下週|下周|改天|稍後|只|僅|仅|\b(no|not|never|cancel|keep|later|without|instead|only)\b|n't/i;

export function consentedBoundaries(answers: readonly string[]): ActionBoundary[] {
  const found = new Set<ActionBoundary>();
  for (const answer of answers) {
    if (NOT_CONSENT.test(answer)) continue;
    for (const [boundary, pattern] of CONSENT_WORDS) {
      if (pattern.test(answer)) found.add(boundary);
    }
  }
  return [...found];
}

function heldBackBeforeAnswer(input: GateInput, boundary: ActionBoundary): boolean {
  if (!input.runId) return false;
  return input.ledger.priorActions.some((record) =>
    record.runId === input.runId && record.verdict === 'blocked' && record.boundary === boundary);
}

function answeredBoundaries(input: GateInput, boundary: ActionBoundary | null): ActionBoundary[] {
  const named = consentedBoundaries(input.answers ?? []);
  if (!boundary || named.includes(boundary)) return named;
  return input.latestPickedFirst === true && heldBackBeforeAnswer(input, boundary) ? [...named, boundary] : named;
}

const BOUNDARY_WORDS: Record<ActionBoundary, string> = {
  draft: 'create a draft or open a compose window',
  modify: 'change, move or create things',
  send: 'send something to other people',
  delete: 'delete things',
};

export interface GateInput {
  serverId: string;
  tool: McpTool;
  args: Args;
  contract: ToolContract;
  ledger: EvidenceLedger;
  intent: GoalIntent | null;
  answers?: readonly string[];
  latestPickedFirst?: boolean;
  runId?: string;
  blockedSoFar: number;
  signature: string;
  exact?: string;
  told?: ReadonlySet<string>;
}

export type GateDecision =
  | { verdict: 'ready' }
  | { verdict: 'needs'; needs: NonNullable<ContractCheck['needs']> }
  | { verdict: 'blocked'; reasons: GateReason[]; recheck?: ActionRecord; transient: boolean; boundary?: ActionBoundary };

const RECHECK_OUTCOMES = new Set(['claimed', 'review_opened', 'partial', 'uncertain']);
const FINAL_FAILURES = new Set(['not_found', 'invalid_args', 'permission']);

function clip(value: string, limit = 60): string {
  return value.length > limit ? `${value.slice(0, limit - 1)}…` : value;
}

function timeOf(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function stringValues(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string');
  return [];
}

export function genericIdCheck(args: Args, ledger: EvidenceLedger): ContractCheck {
  const reasons: GateReason[] = [];
  for (const [key, value] of Object.entries(args)) {
    if (!isIdLikeKey(key)) continue;
    const unseen = stringValues(value).filter((item) => !ledger.hasValue(item));
    if (unseen.length === 0) continue;
    reasons.push({
      code: 'target_unobserved',
      message: `"${key}" is "${clip(unseen[0])}", which no tool result and nothing the user wrote contains. Use the exact value from a (read) result.`,
    });
  }
  return { reasons };
}

function priorNeedingRecheck(input: GateInput, key: string | null): ActionRecord | undefined {
  return allActions(input.ledger).reverse().find((record) => record.serverId === input.serverId
    && ((key !== null && record.targetKey === key) || (record.pending === true && record.runId === input.runId && record.tool === input.tool.name))
    && record.verdict === 'ready'
    && record.confirmed !== 'denied'
    && RECHECK_OUTCOMES.has(record.outcome ?? '')
    && record.verification?.status !== 'verified'
    && !input.ledger.checked.has(actionId(record))
    && !checkedBeforePause(input, record));
}

function checkedBeforePause(input: GateInput, record: ActionRecord): boolean {
  return input.ledger.priorActions.some((held) => held.runId === input.runId && held.recheck?.of === actionId(record));
}

function recheckMessage(prior: ActionRecord): string {
  const when = timeOf(prior.at);
  if (prior.pending) {
    return `At ${when} this was started (${prior.label}) and its result never came back, so it may have gone through. What could be looked up about it is below. Do not do it again on your own: tell the user it may already have happened, and repeat it only if they then ask for that. Only a call for something else altogether may be proposed again as it is.`;
  }
  if (prior.outcome === 'review_opened') {
    return `At ${when} a window was already opened for this (${prior.label}). It may still be open and unsaved in the user's app. Tell the user about it; open another only if that is what they want.`;
  }
  return `At ${when} this was already done (${prior.label}) and never confirmed. Its current state is checked below — use that before doing it again.${prior.risk === 'external' ? ` ${NOT_FOUND_IS_NO_PROOF}` : ''}`;
}

const NOT_FOUND_IS_NO_PROOF = 'Not finding it where it should be is no proof that it was not sent. Send it again only when the user asks for that knowing it; if they have not, ask them with "choices", the FIRST one agreeing to it.';

const REPEAT_CODES = new Set(['prior_action_unchecked', 'already_made']);

function repeatAgreed(input: GateInput, made: ActionRecord): boolean {
  const { exact } = input;
  if (input.latestPickedFirst !== true || !exact) return false;
  const same = made.edited?.length ? [exact] : [exact, ...made.exact ?? []];
  const { priorActions } = input.ledger;
  const at = priorActions.indexOf(made);
  return at >= 0 && priorActions.slice(at + 1).some((record) => record.runId === input.runId
    && record.verdict === 'blocked'
    && REPEAT_CODES.has(record.reasons?.[0]?.code ?? '')
    && record.exact?.some((one) => same.includes(one)));
}

function alreadyMade(input: GateInput): ActionRecord | undefined {
  const { exact, runId } = input;
  if (!exact || !runId) return undefined;
  return allActions(input.ledger).reverse().find((record) => record.runId === runId
    && record.exact?.includes(exact)
    && record.verdict === 'ready'
    && record.confirmed !== 'denied'
    && record.outcome !== 'failed'
    && (record.verification?.status !== 'not_found' || (sentButNotFound(record) && !input.told?.has(actionId(record))))
    && !repeatAgreed(input, record));
}

export function repeatIsForTheGate(ledger: EvidenceLedger, runId: string, exact: string): boolean {
  const last = allActions(ledger).reverse().find((record) => record.runId === runId && record.verdict === 'ready' && record.exact?.includes(exact));
  return runId !== '' && last !== undefined && last.confirmed !== 'denied' && (last.outcome === 'uncertain' || sentButNotFound(last));
}

function madeMessage(made: ActionRecord): string {
  const when = timeOf(made.at);
  if (sentButNotFound(made)) return `Exactly this went out at ${when}${made.edited ? ', in the version the user changed' : ''}. ${NOT_FOUND_IS_NO_PROOF} What a new look-up finds is below.`;
  if (made.pending || made.outcome === 'uncertain') return `Exactly this was started at ${when} and may have gone through. It is never repeated by itself: tell the user it may already have happened and what could be checked.`;
  return `Exactly this was already done at ${when}${made.edited ? ', in the version the user changed' : ''}. It is not done twice: go on with the next thing, or finish.`;
}

export function decideAction(input: GateInput): GateDecision {
  const { args, contract, ledger } = input;
  if (input.blockedSoFar >= MAX_BLOCKED_PER_RUN) {
    return {
      verdict: 'blocked',
      transient: false,
      reasons: [{
        code: 'too_many_blocks',
        message: `${MAX_BLOCKED_PER_RUN} changes in this run were already held back. Ask the user for what is missing, or finish and say what you could not do.`,
      }],
    };
  }

  const boundary = contract.boundary(args);
  const declared = input.intent?.change ?? DEFAULT_CHANGE;
  const allowed = allowedBoundaries({ change: [...declared, ...answeredBoundaries(input, boundary)], content: 'none' });
  if (boundary && !allowed.has(boundary)) {
    return {
      verdict: 'blocked',
      transient: false,
      boundary,
      reasons: [{
        code: 'boundary_exceeded',
        message: `This call would ${BOUNDARY_WORDS[boundary]}, and the GOAL did not ask for that. Do only what the GOAL asks; if you believe it should, ask the user first with "choices", the FIRST one agreeing to it — only the user picking that one allows it.`,
      }],
    };
  }

  const failed = allActions(ledger).find((record) => record.signature === input.signature
    && record.outcome === 'failed'
    && FINAL_FAILURES.has(record.failure ?? ''));
  if (failed) {
    return {
      verdict: 'blocked',
      transient: false,
      reasons: [{
        code: 'repeat_of_failure',
        message: `This exact call already failed at ${timeOf(failed.at)} (${failed.summary ?? 'error'}). Fix what was wrong instead of sending it again.`,
      }],
    };
  }

  const key = contract.targetKey?.(args) ?? null;
  const prior = priorNeedingRecheck(input, key || null);
  if (prior) {
    return {
      verdict: 'blocked',
      transient: true,
      recheck: prior,
      reasons: [{ code: 'prior_action_unchecked', message: recheckMessage(prior) }],
    };
  }

  const made = alreadyMade(input);
  if (made) {
    const missed = sentButNotFound(made);
    return {
      verdict: 'blocked',
      transient: missed,
      ...(missed ? { recheck: made } : {}),
      reasons: [{ code: 'already_made', message: madeMessage(made) }],
    };
  }

  const check = contract.check ? contract.check(args, ledger) : genericIdCheck(args, ledger);
  if (check.needs && check.needs.length > 0) return { verdict: 'needs', needs: check.needs };
  if (check.reasons.length > 0) return { verdict: 'blocked', reasons: check.reasons, transient: false };
  return { verdict: 'ready' };
}

export function formatBlocked(reasons: readonly GateReason[], extra: readonly string[] = []): string {
  return maskSecrets([
    'BLOCKED — this call did not run and nothing changed:',
    ...reasons.map((reason) => {
      const choices = reason.choices?.length
        ? ` Choices: ${reason.choices.map((choice) => `"${choice}"`).join(', ')}.`
        : '';
      return `- ${reason.message}${choices}`;
    }),
    ...extra,
    'Fix what is named above, or ask the user. Do not send this call again unchanged.',
  ].join('\n'), false);
}
