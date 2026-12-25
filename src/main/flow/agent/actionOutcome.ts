import { UNSENT_NOTICE_KEYS } from './toolContracts';
import type { FailureClass, InterpretedResult, OutcomeNotice, VerificationResult } from './toolContracts';
import { sentButNotFound, wasMade } from './evidenceLedger';
import type { ActionRecord } from './evidenceLedger';
import type { AgentWriteOutcome } from './writeOutcome';
import { toolTitleKey } from './contractRegistry';
import { maskSecrets } from './secretMask';
import { readableToolId } from '../../../shared/agentStepLabel';

export { readableToolId };

export function resultCheckLine(result: InterpretedResult): string {
  return maskSecrets(resultCheck(result), false);
}

function resultCheck(result: InterpretedResult): string {
  switch (result.outcome) {
    case 'claimed': return `RESULT CHECK: CLAIMED — ${result.summary}.`;
    case 'review_opened': return `RESULT CHECK: REVIEW WINDOW OPENED — ${result.summary}.`;
    case 'partial': return `RESULT CHECK: PARTIAL — ${result.summary}.`;
    case 'uncertain': return `RESULT CHECK: UNCLEAR — ${result.summary}. Do not claim it worked.`;
    case 'failed':
      return `RESULT CHECK: FAILED — ${result.summary}.${nothingChanged(result) ? ' Nothing changed.' : ' The answer does not say whether anything changed before it failed: look before repeating it.'}${result.failure === 'not_found'
        ? ' Find the item again with a (read) tool instead of resending this call.'
        : ''}`;
    default: return '';
  }
}

const UNSENT_KEYS: ReadonlySet<string> = new Set(Object.values(UNSENT_NOTICE_KEYS));
const REFUSED = new Set<FailureClass>(['not_found', 'invalid_args', 'permission', 'unavailable']);

function nothingChanged(result: InterpretedResult): boolean {
  return REFUSED.has(result.failure ?? 'unknown') || UNSENT_KEYS.has(result.notice?.key ?? '');
}

export function verificationLine(result: VerificationResult, accepted = false): string {
  const evidence = maskSecrets(result.evidence, false);
  switch (result.status) {
    case 'verified': return `RESULT CHECK: VERIFIED — ${evidence}.`;
    case 'not_found': return accepted
      ? `RESULT CHECK: ACCEPTED, NOT CONFIRMED — the tool took it for sending, but ${evidence}. That is no proof that it was not sent: tell the user it was accepted and could not be confirmed, and do not send it again by yourself.`
      : `RESULT CHECK: NOT VERIFIED — the tool said it was done, but ${evidence}. Do not claim it worked.`;
    default: return `RESULT CHECK: COULD NOT VERIFY — ${evidence}. Say it could not be confirmed.`;
  }
}

export function writesMade(records: readonly ActionRecord[]): AgentWriteOutcome {
  const made = records.filter((record) => wasMade(record) && (record.verification?.status !== 'not_found' || sentButNotFound(record)));
  const unconfirmed = made.filter((record) => record.verification?.status !== 'verified'
    && (record.outcome === 'uncertain' || record.outcome === 'partial' || sentButNotFound(record))).length;
  return { attempted: made.length, succeeded: made.length - unconfirmed, ...(unconfirmed > 0 ? { unconfirmed } : {}) };
}

export function recordNotice(record: ActionRecord): OutcomeNotice | null {
  if (record.verdict !== 'ready' || record.confirmed === 'denied' || !record.outcome) return null;
  if (record.verification) return record.verification.notice ?? null;
  if (record.outcome === 'succeeded') return null;
  return record.notice ?? null;
}

const HELD_BACK_KEYS: Readonly<Record<string, string>> = {
  boundary_exceeded: 'agent.outcome.heldBack.notAsked',
  actor_missing: 'agent.outcome.heldBack.account',
  actor_unknown: 'agent.outcome.heldBack.account',
  actor_unresolved: 'agent.outcome.heldBack.account',
  target_unobserved: 'agent.outcome.heldBack.target',
  target_ambiguous: 'agent.outcome.heldBack.target',
  folder_mismatch: 'agent.outcome.heldBack.target',
  context_unavailable: 'agent.outcome.heldBack.target',
  content_suspect: 'agent.outcome.heldBack.content',
  split_required: 'agent.outcome.heldBack.content',
};

export function heldBackNotice(record: ActionRecord, later: readonly ActionRecord[]): OutcomeNotice | null {
  if (record.verdict !== 'blocked') return null;
  if (laterCallGotPast(record, later)) return null;
  if (record.reasons?.[0]?.code === 'prior_action_unchecked' && record.recheck) return earlierChangeNotice(record);
  if (record.reasons?.[0]?.code === 'already_made') return null;
  const key = HELD_BACK_KEYS[record.reasons?.[0]?.code ?? ''] ?? 'agent.outcome.heldBack.other';
  return { key, vars: { tool: record.tool } };
}

function earlierChangeNotice(record: ActionRecord): OutcomeNotice {
  const recheck = record.recheck!;
  const time = hhmm(recheck.at);
  if (recheck.outcome === 'review_opened') return { key: 'agent.outcome.heldBack.windowOpen', vars: { tool: record.tool, time } };
  const found = recheck.verification?.status === 'verified' || recheck.verification?.status === 'not_found';
  if (found && recheck.verification?.notice) return recheck.verification.notice;
  if (recheck.outcome === 'partial' || recheck.outcome === 'uncertain') {
    return recheck.notice ?? { key: 'agent.outcome.heldBack.other', vars: { tool: record.tool } };
  }
  return { key: 'agent.outcome.heldBack.doneEarlier', vars: { tool: record.tool, time } };
}

function laterRetryWentThrough(record: ActionRecord, later: readonly ActionRecord[]): boolean {
  if (record.outcome !== 'failed' || record.targetKey === null) return false;
  return later.some((next) => next.verdict === 'ready'
    && next.confirmed !== 'denied'
    && next.serverId === record.serverId
    && next.tool === record.tool
    && next.targetKey === record.targetKey
    && recipientsOf(next.args) === recipientsOf(record.args)
    && next.outcome !== undefined
    && next.outcome !== 'failed');
}

const RECIPIENT_ARGS = ['to', 'cc', 'bcc'] as const;

function recipientsOf(args: Record<string, unknown>): string {
  return RECIPIENT_ARGS
    .map((key) => {
      const value = args[key];
      const list = Array.isArray(value) ? value.map(String) : String(value ?? '').split(/[,;]/);
      return list.map((entry) => entry.trim().toLowerCase()).filter(Boolean).sort().join(',');
    })
    .join('|');
}

function laterCallGotPast(record: ActionRecord, later: readonly ActionRecord[]): boolean {
  return later.some((next) => next.verdict === 'ready'
    && next.confirmed !== 'denied'
    && next.serverId === record.serverId
    && next.tool === record.tool);
}

function footerNotice(record: ActionRecord, later: readonly ActionRecord[]): OutcomeNotice | null {
  const notice = recordNotice(record);
  if (notice && UNSENT_KEYS.has(notice.key) && laterCallGotPast(record, later)) return null;
  if (laterRetryWentThrough(record, later)) return null;
  return notice ?? heldBackNotice(record, later);
}

type Translate = (key: string, vars: Record<string, string>) => string;

export function toolDisplayName(record: Pick<ActionRecord, 'serverId' | 'tool' | 'title'>, translate: Translate): string {
  const key = toolTitleKey(record.serverId, record.tool);
  const named = key ? translate(key, {}).trim() : '';
  if (named && named !== key) return named;
  return record.title?.trim() || readableToolId(record.tool);
}

function noticeText(record: ActionRecord, notice: OutcomeNotice, translate: Translate): string {
  const vars = 'tool' in notice.vars ? { ...notice.vars, tool: toolDisplayName(record, translate) } : notice.vars;
  return translate(notice.key, vars).trim();
}

function editedNotice(record: ActionRecord): OutcomeNotice | null {
  const went = record.outcome === 'succeeded' || record.outcome === 'claimed';
  if (!record.edited?.length || !went || record.verification?.status === 'not_found') return null;
  return { key: record.risk === 'external' ? 'agent.outcome.editedSent' : 'agent.outcome.editedDone', vars: { tool: record.tool } };
}

export function buildActionFooter(
  records: readonly ActionRecord[],
  translate: Translate,
): string {
  const lines = [...new Set(records
    .flatMap((record, index) => [footerNotice(record, records.slice(index + 1)), editedNotice(record)]
      .map((notice) => (notice ? noticeText(record, notice, translate) : '')))
    .filter(Boolean))];
  if (lines.length === 0) return '';
  return [`**${translate('agent.outcome.heading', {})}**`, ...lines.map((line) => `- ${line}`)].join('\n');
}

function foundDone(record: ActionRecord): boolean {
  return record.verification?.status === 'verified'
    || (record.verdict === 'blocked' && record.recheck?.verification?.status === 'verified');
}

export function unsettledLines(records: readonly ActionRecord[], translate: Translate): string[] {
  return [...new Set(records.flatMap((record, index) => {
    const notice = foundDone(record) ? null : footerNotice(record, records.slice(index + 1));
    if (!notice) return [];
    return [maskSecrets(noticeText(record, { key: notice.key, vars: { ...notice.vars, ...notice.modelVars } }, translate), false)];
  }))].filter(Boolean);
}

export function withActionFooter(answer: string, footer: string): string {
  if (!footer) return answer;
  const trimmed = answer.trimEnd();
  return trimmed.includes(footer) ? trimmed : `${trimmed}\n\n${footer}`;
}

function hhmm(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function statusOf(record: ActionRecord): string {
  if (record.confirmed === 'denied') return 'DECLINED BY THE USER';
  if (record.verification?.status === 'verified') return `VERIFIED (${record.verification.evidence})`;
  if (record.pending) return 'STARTED, RESULT UNKNOWN (it may have gone through; never repeat it by yourself)';
  if (sentButNotFound(record)) return `ACCEPTED, NOT CONFIRMED (${record.verification?.evidence ?? ''}; no proof that it was not sent, never send it again by yourself)`;
  if (record.verification?.status === 'not_found') return `SAID DONE, BUT NOT FOUND (${record.verification.evidence})`;
  switch (record.outcome) {
    case 'review_opened': return 'REVIEW WINDOW OPENED (nothing saved, nothing sent)';
    case 'claimed': return 'SAID DONE, NOT VERIFIED';
    case 'partial': return `PARTIAL (${record.summary ?? ''})`;
    case 'failed': return `FAILED (${record.summary ?? ''})`;
    case 'uncertain': return 'UNCLEAR';
    default: return 'DONE';
  }
}

const EARLIER_ACTIONS_LIMIT = 5;
const EARLIER_ACTIONS_MAX_CHARS = 900;

export function renderActionLines(records: readonly ActionRecord[], limit = EARLIER_ACTIONS_LIMIT): string {
  const ran = records.filter((record) => record.verdict === 'ready').slice(-limit);
  const lines: string[] = [];
  let used = 0;
  for (const record of [...ran].reverse()) {
    const line = maskSecrets(`- ${hhmm(record.at)} ${record.server} ${record.label} → ${statusOf(record)}`, false).replace(/\s+/g, ' ');
    if (used + line.length > EARLIER_ACTIONS_MAX_CHARS) break;
    lines.unshift(line);
    used += line.length + 1;
  }
  return lines.join('\n');
}
