import { createHash } from 'node:crypto';
import { approvalVia, logAccess, refusal } from './agentAccessLog';
import type { McpRegistry } from '../../mcp';
import { withApprovedFacts } from '../../mcp/approvedFacts';
import { REDIRECTED_CHANGE, UNANSWERED_CHANGE, wentRedirected, wentUnanswered } from './confirmUnanswered';
import type { McpCallNotSentError, McpNotConnectedError } from '../../mcp/mcpRegistry';
import type { McpCallAccess, McpTool } from '../../mcp/mcpTypes';
import { errorText } from '../../../shared/errorText';
import type { TurnWidget } from '../../../shared/widgets/turnWidgets';
import { FlowAbortError, withAbort } from '../runtime';
import { maskSecrets } from './secretMask';
import { canonicalArguments, formatMcpObservation, isArgumentError, notUsedNote, resolveMcpTool, schemaHint, unlistedArguments, validateMcpArguments } from './mcpTools';
import type { McpAction, McpRuntimeIndex } from './mcpTools';
import { isPassingFailure } from './passingFailure';
import { resolveToolContract } from './contractRegistry';
import { decideAction, formatBlocked, repeatIsForTheGate } from './actionGate';
import type { GateDecision, GoalIntent } from './actionGate';
import { callSignature, changeSignature } from './callSignature';
import { approvedCallOf, withUserChanges } from './confirmEdits';
import { createConfirmReview } from './confirmReview';
import type { ConfirmReview } from './confirmReview';
import { sensitiveRows, withSensitiveNotices } from './sensitiveRows';
import type { FormText } from '../../../shared/actionForm';
import { actionId, sentButNotFound, withTypedWords } from './evidenceLedger';
import type { ActionRecord, EvidenceLedger } from './evidenceLedger';
import { resultCheckLine, verificationLine } from './actionOutcome';
import { failedResult, uncertainResult, unsentResult } from './toolContracts';
import type {
  Args, DescribedRow, InterpretedResult, ReadCaller, StandsFor, ToolCaller, ToolContract, ToolRisk, UnsentReason, VerificationResult,
} from './toolContracts';

export interface McpConfirmRequest {
  kind: 'mcp';
  serverId: string;
  serverName: string;
  toolName: string;
  toolTitle?: string;
  summary?: string;
  args: Record<string, unknown>;
  risk?: ToolRisk;
  rows?: DescribedRow[];
  forceAsk?: boolean;
  review?: ConfirmReview;
  standsFor?: string;
}

export type McpStage = 'verifying';

export interface McpStepContext {
  index: McpRuntimeIndex;
  registry: McpRegistry;
  ledger: EvidenceLedger;
  runId: string;
  intent: GoalIntent | null;
  answers?: readonly string[];
  latestPickedFirst?: boolean;
  gate: { blocked: number; autoContext: number };
  unattended?: boolean;
  caller?: ToolCaller;
  confirm: (request: McpConfirmRequest) => Promise<boolean>;
  deferChanges?: boolean | readonly string[];
  approvedStandsFor?: string;
  onStage?: (stage: McpStage) => void;
  keepPictures?: (files: readonly string[]) => Promise<void>;
  keepDisplayText?: (text: string, result?: string) => void;
  keepDocuments?: (files: readonly string[]) => Promise<void>;
  keepVideoList?: (link: string) => void;
  keepWidget?: (widget: TurnWidget) => void;
  drawsWidgets?: boolean;
  deliversFiles?: boolean;
  callAccess?: () => McpCallAccess;
  saveActions?: () => Promise<void>;
  log: (line: string) => void;
  signal?: AbortSignal;
}

export interface McpStepResult {
  observation: string;
  status: 'ok' | 'error';
  write: boolean;
  landed: boolean;
  transientBlock: boolean;
  record?: ActionRecord;
  ran?: Args;
  unsure?: true;
  touched?: true;
  passing?: true;
  handedOver?: string;
  deferred?: McpConfirmRequest;
}

const MAX_AUTO_CONTEXT = 2;

export const FILES_NOT_DELIVERED = 'This chat cannot receive files: the file stays on the computer. Never describe it as sent or attached.';

function callRegistry(ctx: McpStepContext, serverId: string, name: string, args: Args, replayable: boolean): ReturnType<McpStepContext['registry']['callTool']> {
  const access = ctx.callAccess?.();
  if (access) return ctx.registry.callTool(serverId, name, args, ctx.signal, replayable, access);
  return replayable ? ctx.registry.callTool(serverId, name, args, ctx.signal, true) : ctx.registry.callTool(serverId, name, args, ctx.signal);
}

function withDelivery(observation: string, ctx: McpStepContext, documents: readonly string[] | undefined): string {
  return ctx.deliversFiles === false && documents?.length ? `${observation}
${FILES_NOT_DELIVERED}` : observation;
}

export const VIDEO_LIST_SHOWN = 'SHOWN TO THE USER: your answer is sent with this search as a numbered list under it: titles with links, channel, length, views, age, and buttons to sort, turn the page and open a video. So finish with one short sentence, and no video titles or links in it. Another search with "show_list" replaces the list.';

export function timetableShown(day: string): string {
  return `DRAWN WITH YOUR ANSWER: every train of ${day} between these two places, with fares; the user pages through it and changes the day there. So answer the question with the one to three trains that fit best (time, train, fare), and no table of the rest and no offer to look up more. You see only the trains below: for another day or hour than theirs, call again with "date" and "time" first, and never write a departure that is not below.`;
}

export function stationShown(day: string): string {
  return `DRAWN WITH YOUR ANSWER: this station's board for the service day ${day}, every way out with its next, first and last trains, and the day's timetable where there is one. So answer only what was asked, no table of the other ways, and never write a departure that is not below.`;
}

function drawnBeside(widgets: readonly TurnWidget[] | undefined): string | undefined {
  for (const widget of widgets ?? []) {
    if (widget.k === 'timetable') return timetableShown(widget.q.d);
    if (widget.k === 'metro') return stationShown(widget.d);
  }
  return undefined;
}

const ARG_CLIP = 2_000;
const TITLE_CLIP = 80;

function clipArgs(args: Args): Args {
  return Object.fromEntries(Object.entries(args).map(([key, value]) => [
    key,
    typeof value === 'string' && value.length > ARG_CLIP ? `${value.slice(0, ARG_CLIP)}…` : value,
  ]));
}

function labelOf(contract: ToolContract, tool: McpTool, args: Args, ledger: EvidenceLedger): string {
  const masked = JSON.parse(JSON.stringify(args, (_key, value: unknown) => (typeof value === 'string' ? maskSecrets(value, false) : value))) as Args;
  return contract.label?.(masked, ledger) ?? tool.name;
}

function unsentReason(err: unknown): UnsentReason | null {
  if (!(err instanceof Error)) return null;
  if ((err as Partial<McpCallNotSentError>).notSent === true) return 'notSent';
  if ((err as Partial<McpNotConnectedError>).notConnected === true) return 'notConnected';
  return null;
}

const REQUEST_TIMEOUT = -32001;
const CUT_AFTER_SENDING = new Set(['ECONNRESET', 'EPIPE', 'ETIMEDOUT', 'ECONNABORTED', 'UND_ERR_SOCKET', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT']);

export function sentWithoutAnswer(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const codes = [(err as { code?: unknown }).code, (err.cause as { code?: unknown } | undefined)?.code];
  return codes.some((code) => code === REQUEST_TIMEOUT || (typeof code === 'string' && CUT_AFTER_SENDING.has(code)));
}

function contractOf(ctx: McpStepContext, serverId: string, name: string): { tool: McpTool; contract: ToolContract } | null {
  const tool = ctx.index.handles.find((handle) => handle.serverId === serverId)?.tools.find((entry) => entry.name === name);
  return tool ? { tool, contract: resolveToolContract(serverId, tool) } : null;
}

function readerFor(ctx: McpStepContext, serverId: string): ReadCaller {
  return async (name, args) => {
    const found = contractOf(ctx, serverId, name);
    const lookup = { connector: serverId, via: 'lookup', operation: 'read', tool: `mcp:${name}` } as const;
    if (!found) {
      logAccess('connector', 'unavailable', lookup);
      return { text: `unknown tool ${name}`, isError: true };
    }
    if (found.contract.risk(args) !== 'read') {
      logAccess('connector', 'gate', lookup);
      return { text: `refused: ${name} is not a read`, isError: true };
    }
    logAccess('connector', 'allowed', lookup);
    try {
      const result = await callRegistry(ctx, serverId, name, args, true);
      if (!result.isError) {
        ctx.ledger.add(found.contract.extractFacts?.(args, result.text) ?? []);
        ctx.ledger.addObservation(result.text);
      }
      return { text: result.text, isError: result.isError };
    } catch (err) {
      if (err instanceof FlowAbortError) throw err;
      return { text: errorText(err), isError: true };
    }
  };
}

function observationOf(text: string, isError: boolean, interpreted: InterpretedResult, tool: McpTool): string {
  const failed = interpreted.outcome === 'failed';
  const base = maskSecrets(formatMcpObservation({ text, isError }), false);
  const shown = failed && !isError ? `ERROR: ${base}` : base;
  return failed && isArgumentError(shown) ? `${shown}${schemaHint(tool)}` : shown;
}

const INVALID_PARAMS = -32602;

function refusesArguments(message: string, err?: unknown): boolean {
  return isArgumentError(message) || (err as { code?: unknown } | null | undefined)?.code === INVALID_PARAMS;
}

function mayPass(message: string, err?: unknown): boolean {
  return !refusesArguments(message, err) && (sentWithoutAnswer(err) || isPassingFailure(message));
}

async function runRead(ctx: McpStepContext, serverId: string, tool: McpTool, contract: ToolContract, args: Args): Promise<McpStepResult> {
  let touched: { touched?: true } = {};
  try {
    const result = await callRegistry(ctx, serverId, tool.name, args, true);
    const interpreted = contract.interpret(result.text, result.isError, args, ctx.ledger);
    const failed = interpreted.outcome === 'failed';
    if (!failed) {
      if (result.pictures?.length || result.documents?.length) touched = { touched: true };
      ctx.ledger.add(contract.extractFacts?.(args, result.text) ?? []);
      ctx.ledger.addObservation(`${JSON.stringify(args)}\n${result.text}`);
      if (result.displayText) ctx.keepDisplayText?.(result.displayText, result.text);
      if (result.pictures?.length) await ctx.keepPictures?.(result.pictures);
      if (result.documents?.length) await ctx.keepDocuments?.(result.documents);
      result.widgets?.forEach((widget) => ctx.keepWidget?.(widget));
    }
    const drawn = !failed && ctx.drawsWidgets && ctx.keepWidget ? drawnBeside(result.widgets) : undefined;
    const shown = !failed && result.videoList && ctx.keepVideoList;
    if (shown) ctx.keepVideoList?.(result.videoList ?? '');
    const read = observationOf(result.text, result.isError, interpreted, tool);
    const observation = shown ? `${VIDEO_LIST_SHOWN}\n${read}` : drawn ? `${drawn}\n${read}` : read;
    return {
      observation: failed ? observation : withDelivery(observation, ctx, result.documents),
      status: failed ? 'error' : 'ok',
      write: false,
      landed: false,
      transientBlock: false,
      ...touched,
      ...(failed && mayPass(result.text) ? { passing: true } : {}),
      ...(!failed && contract.userFinishes ? { handedOver: contract.userFinishes } : {}),
    };
  } catch (err) {
    if (err instanceof FlowAbortError) throw err;
    const message = errorText(err);
    const hint = refusesArguments(message, err) ? schemaHint(tool) : '';
    const passing = !touched.touched && mayPass(message, err);
    return {
      observation: `ERROR: ${message}${hint}`,
      status: 'error',
      write: false,
      landed: false,
      transientBlock: false,
      ...touched,
      ...(passing ? { passing: true } : {}),
    };
  }
}

async function recheckPrior(ctx: McpStepContext, prior: ActionRecord): Promise<string[]> {
  ctx.ledger.checked.add(actionId(prior));
  const found = contractOf(ctx, prior.serverId, prior.tool);
  if ((prior.outcome !== 'claimed' && prior.outcome !== 'uncertain') || !found?.contract.verify) return [];
  ctx.onStage?.('verifying');
  let result: VerificationResult;
  try {
    result = await withAbort(found.contract.verify(prior.args, prior.at, ctx.ledger, readerFor(ctx, prior.serverId), prior.answer), ctx.signal);
  } catch (err) {
    if (err instanceof FlowAbortError) throw err;
    result = { status: 'unavailable', evidence: errorText(err) };
  }
  prior.verification = result;
  if (result.status === 'verified') delete prior.pending;
  return [`PRIOR ACTION CHECK: ${verificationLine(result, sentButNotFound(prior))}`];
}

export function isRepeatForTheGate(ctx: Pick<McpStepContext, 'ledger' | 'runId'> & { index: McpRuntimeIndex }, action: McpAction): boolean {
  const resolved = resolveMcpTool(ctx.index, action.server, action.name);
  if (!resolved) return false;
  const { serverId, tool } = resolved;
  return repeatIsForTheGate(ctx.ledger, ctx.runId, changeSignature(serverId, tool.name, canonicalArguments(tool, action.arguments)));
}

function signatureOf(action: McpAction, args: Args): string {
  return callSignature(`mcp:${action.name}`, { server: action.server, arguments: JSON.stringify(args) });
}

const REFUSAL_KEYS: Readonly<Record<string, string>> = {
  prior_action_unchecked: 'agent.confirm.form.error.sentBefore',
  already_made: 'agent.confirm.form.error.repeat',
  repeat_of_failure: 'agent.confirm.form.error.failedBefore',
};
const REFUSED = { key: 'agent.confirm.form.error.refused' } as const;

export async function executeMcpProposal(
  ctx: McpStepContext,
  action: McpAction,
  step: number,
  signature: string,
): Promise<McpStepResult> {
  const resolved = resolveMcpTool(ctx.index, action.server, action.name);
  if (!resolved) {
    logAccess('connector', 'unavailable', { connector: action.server });
    return { observation: `ERROR: Unknown MCP tool ${action.server}/${action.name}`, status: 'error', write: false, landed: false, transientBlock: false };
  }
  const { serverId, tool } = resolved;
  const args = canonicalArguments(tool, action.arguments);
  const contract = resolveToolContract(serverId, tool);
  const risk = contract.risk(args);
  const write = risk !== 'read';
  const access = { connector: serverId, operation: risk };

  const argCheck = validateMcpArguments(tool, args);
  if (!argCheck.ok) {
    logAccess('connector', 'invalid_arguments', access);
    return { observation: `ERROR: ${argCheck.error}${schemaHint(tool)}`, status: 'error', write, landed: false, transientBlock: false };
  }
  const caller = (): ToolCaller => ({ ...ctx.caller, ...(ctx.callAccess ? { access: ctx.callAccess() } : {}) });
  const unlessStopped = <T>(work: T | Promise<T>): Promise<T> => withAbort(Promise.resolve(work), ctx.signal);
  const refused = write ? await unlessStopped(contract.precheck?.(args, caller())) : null;
  if (refused) {
    logAccess('connector', 'precheck', access);
    return { observation: `ERROR: ${refused}`, status: 'error', write, landed: false, transientBlock: false };
  }
  if (!write) {
    logAccess('connector', 'allowed', access);
    const unlisted = unlistedArguments(tool, args);
    const listed = unlisted.length === 0 ? args : Object.fromEntries(Object.entries(args).filter(([key]) => !unlisted.includes(key)));
    const asked = contract.readArgs?.(listed, ctx.ledger);
    const notes = [notUsedNote(tool, [...unlisted, ...(action.unread ?? [])]), asked?.note ?? ''].filter(Boolean).join('\n');
    if (asked && asked.args !== listed) ctx.log(`✂️ [Agent] mcp:${tool.name} goes out without what the user never said: ${JSON.stringify(asked.args)}`);
    const result = await runRead(ctx, serverId, tool, contract, asked?.args ?? listed);
    return result.status === 'ok' && notes ? { ...result, observation: `${notes}\n${result.observation}` } : result;
  }

  const read = readerFor(ctx, serverId);
  const proposed = changeSignature(serverId, tool.name, args);
  const decideOn = async (
    call: { args: Args; signature: string; exact: string; told?: ReadonlySet<string> }, ledger: EvidenceLedger, lookups: { autoContext: number },
  ): Promise<GateDecision> => {
    const decide = () => decideAction({
      ...call, serverId, tool, contract, ledger, intent: ctx.intent, blockedSoFar: ctx.gate.blocked,
      runId: ctx.runId,
      ...(ctx.answers ? { answers: ctx.answers } : {}),
      ...(ctx.latestPickedFirst ? { latestPickedFirst: true } : {}),
    });
    let decision = decide();
    while (decision.verdict === 'needs' && lookups.autoContext < MAX_AUTO_CONTEXT) {
      lookups.autoContext += 1;
      for (const need of decision.needs) await unlessStopped(read(need.tool, need.args));
      decision = decide();
    }
    return decision;
  };
  const decision = await decideOn({ args, signature, exact: proposed }, ctx.ledger, ctx.gate);

  const serverTitle = (tool.title ?? tool.annotations?.title ?? '').trim().slice(0, TITLE_CLIP);
  const base: ActionRecord = {
    runId: ctx.runId,
    step,
    serverId,
    server: action.server,
    tool: tool.name,
    ...(serverTitle ? { title: serverTitle } : {}),
    args: clipArgs(args),
    risk,
    targetKey: contract.targetKey?.(args) ?? null,
    signature,
    label: labelOf(contract, tool, args, ctx.ledger),
    at: new Date().toISOString(),
    verdict: 'ready',
  };

  if (decision.verdict !== 'ready') {
    const reasons = decision.verdict === 'blocked'
      ? decision.reasons
      : [{ code: 'context_unavailable', message: 'What this call depends on could not be looked up. Look it up with a (read) tool first.' }];
    const prior = decision.verdict === 'blocked' ? decision.recheck : undefined;
    const crossed = decision.verdict === 'blocked' ? decision.boundary : undefined;
    const extra = prior ? await recheckPrior(ctx, prior) : [];
    logAccess('connector', 'gate', access);
    ctx.gate.blocked += 1;
    const record: ActionRecord = {
      ...base,
      verdict: 'blocked',
      exact: [proposed],
      ...(crossed ? { boundary: crossed } : {}),
      reasons: reasons.map(({ code, message }) => ({ code, message })),
      ...(prior ? {
        recheck: {
          of: actionId(prior),
          at: prior.at,
          ...(prior.outcome ? { outcome: prior.outcome } : {}),
          ...(prior.notice ? { notice: prior.notice } : {}),
          ...(prior.verification ? { verification: prior.verification } : {}),
        },
      } : {}),
    };
    ctx.ledger.actions.push(record);
    ctx.log(`🚧 [Agent] held back mcp:${tool.name} — ${reasons.map((reason) => reason.code).join(', ')}`);
    return {
      observation: formatBlocked(reasons, extra),
      status: 'error',
      write: true,
      landed: false,
      transientBlock: decision.verdict === 'blocked' && decision.transient,
      record,
    };
  }

  if (ctx.signal?.aborted) throw new FlowAbortError();
  const standsFor = async (): Promise<{ hash?: string; facts?: StandsFor['facts'] }> => {
    const now = await unlessStopped(contract.standsFor?.(args, { ledger: ctx.ledger, read, caller: caller() }));
    return now ? { hash: createHash('sha256').update(now.id).digest('hex').slice(0, 32), facts: now.facts } : {};
  };
  const declared = contract.confirm(args);
  const policy = declared === 'never' && ctx.unattended ? 'ask' : declared;
  let confirmed: ActionRecord['confirmed'] = 'auto';
  let asked: McpConfirmRequest | undefined;
  if (policy !== 'never') {
    const deferred = ctx.deferChanges === true || (Array.isArray(ctx.deferChanges) && ctx.deferChanges.includes(serverId));
    let asOf: string | undefined;
    if (deferred) {
      try {
        asOf = (await standsFor()).hash;
      } catch (err) {
        if (ctx.signal?.aborted) throw new FlowAbortError();
        return {
          observation: `ERROR: Nothing was sent and the user was not asked: what this change is about could not be looked up (${maskSecrets(errorText(err), false)}). Try it once more, or tell the user it was not made and why.`,
          status: 'error', write: true, landed: false, transientBlock: true,
        };
      }
    }
    const serverName = ctx.index.byHandle.get(action.server)?.serverName ?? action.server;
    const request: McpConfirmRequest = {
      kind: 'mcp', serverId, serverName, toolName: tool.name, ...(serverTitle ? { toolTitle: serverTitle } : {}),
      ...(action.confirm ? { summary: action.confirm } : {}), args, risk,
      rows: [
        ...contract.describe?.(args, ctx.ledger) ?? [],
        ...await unlessStopped(contract.effects?.(args, caller())) ?? [],
        ...(risk === 'external' ? sensitiveRows(args) : []),
      ],
      forceAsk: policy === 'always',
      ...(asOf ? { standsFor: asOf } : {}),
    };
    if (deferred) {
      logAccess('connector', 'pending', { ...access, via: 'chat' });
      return { observation: '', status: 'ok', write: true, landed: false, transientBlock: false, deferred: request };
    }
    const { compose, applyEdits } = contract;
    if (compose && applyEdits && !ctx.unattended && !ctx.caller?.bot) {
      const told = new Set<string>();
      const refuses = async (edited: Args, typed: readonly string[]): Promise<FormText | null> => {
        const held = (code: string): void => ctx.log(`🚧 [Agent] the edited mcp:${tool.name} cannot run — ${code}`);
        const sameKind = contract.risk(edited) === risk && contract.boundary(edited) === contract.boundary(args) && contract.confirm(edited) === declared;
        if (!sameKind || !validateMcpArguments(tool, edited).ok) {
          held(sameKind ? 'invalid_arguments' : 'another kind of change');
          return REFUSED;
        }
        if (await contract.precheck?.(edited, caller())) {
          held('precheck');
          return REFUSED;
        }
        const verdict = await decideOn(
          { args: edited, signature: signatureOf(action, edited), exact: changeSignature(serverId, tool.name, edited), told },
          withTypedWords(ctx.ledger, typed), { autoContext: 0 },
        );
        if (verdict.verdict === 'ready') return null;
        const code = verdict.verdict === 'blocked' ? verdict.reasons[0]?.code ?? '' : 'context_unavailable';
        held(code);
        if (verdict.verdict === 'blocked' && verdict.recheck) {
          await recheckPrior({ ...ctx, onStage: undefined }, verdict.recheck);
          told.add(actionId(verdict.recheck));
          return { key: REFUSAL_KEYS.prior_action_unchecked };
        }
        return REFUSAL_KEYS[code] ? { key: REFUSAL_KEYS[code] } : REFUSED;
      };
      const composeWarned: typeof compose = async (shown, context) => {
        const form = await compose(shown, context);
        return form && risk === 'external' ? withSensitiveNotices(form, shown) : form;
      };
      request.review = createConfirmReview({
        request, args, contract: { compose: composeWarned, applyEdits }, refused: refuses, log: ctx.log,
        context: { ledger: ctx.ledger, read, get caller() { return caller(); } },
      });
    }
    asked = request;
    confirmed = await ctx.confirm(request) ? 'approved' : 'denied';
  }
  if (confirmed === 'denied' && !ctx.unattended && asked && wentRedirected(asked)) {
    logAccess('connector', 'redirected', { ...access, via: 'confirmation' });
    return { observation: REDIRECTED_CHANGE, status: 'error', write: false, landed: false, transientBlock: false };
  }
  if (confirmed === 'denied') {
    logAccess('connector', ctx.unattended || !asked ? 'unapproved' : refusal(asked),
      { ...access, via: 'confirmation' });
    const record: ActionRecord = { ...base, confirmed, exact: [proposed] };
    ctx.ledger.actions.push(record);
    return {
      observation: ctx.unattended
        ? 'ERROR: Nothing was sent: this change cannot be approved from this chat. Do not retry it — tell the user it was not made and finish.'
        : asked && wentUnanswered(asked)
          ? UNANSWERED_CHANGE
          : 'ERROR: The user declined this write operation. Do not retry it — take a different approach or finish.',
      status: 'error', write: true, landed: false, transientBlock: false, record,
    };
  }

  let standing: StandsFor['facts'];
  if (ctx.approvedStandsFor) {
    const now = await standsFor().catch(() => undefined);
    if (ctx.signal?.aborted) throw new FlowAbortError();
    standing = now?.facts;
    if (now?.hash !== ctx.approvedStandsFor) {
      logAccess('connector', 'gate', { ...access, via: 'chat' });
      ctx.log(`🚧 [Agent] mcp:${tool.name} was not sent — it no longer stands for what was approved`);
      return {
        observation: 'ERROR: Nothing was sent: what the user approved has changed since they were asked (the chat, the account, the sender or the item is no longer the same, or could not be looked up). Tell them so if it matters. Look it up again; if the change is still wanted, propose it again and they are asked again.',
        status: 'error', write: true, landed: false, transientBlock: true,
      };
    }
  }
  logAccess('connector', 'allowed', { ...access, via: asked ? approvalVia(asked) : 'policy' });
  const approved = asked ? approvedCallOf(asked) : undefined;
  const sentArgs = approved?.args ?? args;
  const sent = approved ? changeSignature(serverId, tool.name, sentArgs) : proposed;
  const record: ActionRecord = {
    ...base,
    ...(sent === proposed ? {} : {
      args: clipArgs(sentArgs),
      targetKey: contract.targetKey?.(sentArgs) ?? null,
      signature: signatureOf(action, sentArgs),
      label: labelOf(contract, tool, sentArgs, ctx.ledger),
    }),
    at: new Date().toISOString(),
    confirmed,
    exact: [...new Set([proposed, sent])],
    ...(approved?.changed.length ? { edited: approved.changed.map(({ key }) => key) } : {}),
  };
  if (ctx.signal?.aborted) throw new FlowAbortError();
  const takeBack = (): void => {
    const at = ctx.ledger.actions.indexOf(record);
    if (at >= 0) ctx.ledger.actions.splice(at, 1);
  };
  const stoppedUnsent = async (): Promise<never> => {
    takeBack();
    await ctx.saveActions?.().catch(() => undefined);
    throw new FlowAbortError();
  };
  if (risk === 'external' || risk === 'destructive' || (risk === 'mutating' && contract.verify)) {
    Object.assign(record, { outcome: 'uncertain', pending: true, summary: 'it was started and no result was written down', notice: { key: 'agent.outcome.noAnswer', vars: { tool: tool.name } } });
    ctx.ledger.actions.push(record);
    try {
      await ctx.saveActions?.();
    } catch (err) {
      takeBack();
      ctx.log(`❌ [Agent] mcp:${tool.name} was not sent: the run could not be saved first (${errorText(err)})`);
      return {
        observation: 'ERROR: Nothing was sent: this run could not be saved on the computer first, and a change that leaves no trace could be made twice. Tell the user it was not sent and that the disk may be full or read-only.',
        status: 'error', write: true, landed: false, transientBlock: true,
      };
    }
    if (ctx.signal?.aborted) await stoppedUnsent();
  }
  let text: string;
  let isError: boolean;
  let documents: readonly string[] | undefined;
  let unsent: UnsentReason | null = null;
  let unanswered = false;
  try {
    const result = await withApprovedFacts(approved ? approved.facts : standing, () => callRegistry(ctx, serverId, tool.name, sentArgs, false));
    text = result.text;
    isError = result.isError;
    unanswered = result.answerLost === true;
    if (!isError && result.documents?.length) {
      documents = result.documents;
      await ctx.keepDocuments?.(result.documents);
    }
  } catch (err) {
    if (err instanceof FlowAbortError) throw err;
    text = errorText(err);
    isError = true;
    unsent = unsentReason(err);
    if (unsent && ctx.signal?.aborted) await stoppedUnsent();
    unanswered = !unsent && sentWithoutAnswer(err);
  }
  let interpreted: InterpretedResult;
  if (unsent) interpreted = unsentResult(text, tool.name, unsent);
  else if (unanswered) interpreted = uncertainResult(text, tool.name);
  else if (isError && !text) interpreted = failedResult('', tool.name);
  else interpreted = contract.interpret(text, isError, sentArgs, ctx.ledger);
  const filed = record.pending === true;
  if (!unanswered) delete record.pending;
  delete record.notice;
  Object.assign(record, {
    outcome: interpreted.outcome,
    ...(interpreted.failure ? { failure: interpreted.failure } : {}),
    summary: interpreted.summary,
    ...(contract.verify ? { answer: text.slice(0, ARG_CLIP) } : {}),
    ...(interpreted.notice ? { notice: interpreted.notice } : {}),
  });
  const lines = [withDelivery(observationOf(text, isError, interpreted, tool), ctx, documents), resultCheckLine(interpreted)];
  if (interpreted.outcome === 'claimed' && contract.verify && !ctx.signal?.aborted) {
    ctx.onStage?.('verifying');
    try {
      record.verification = await contract.verify(sentArgs, record.at, ctx.ledger, read, text);
    } catch (err) {
      record.verification = { status: 'unavailable', evidence: errorText(err) };
    }
    lines.push(verificationLine(record.verification, sentButNotFound(record)));
  }
  if (!filed) ctx.ledger.actions.push(record);
  await ctx.saveActions?.().catch((err: unknown) => ctx.log(`⚠️ [Agent] the result of mcp:${tool.name} was not saved yet: ${errorText(err)}`));
  const failed = interpreted.outcome === 'failed';
  const observation = lines.filter(Boolean).join('\n');
  return {
    observation: approved ? withUserChanges(observation, approved, !failed) : observation,
    status: failed ? 'error' : 'ok',
    write: true,
    landed: !failed && record.verification?.status !== 'not_found',
    ...(sent === proposed ? {} : { ran: sentArgs }),
    ...(interpreted.outcome === 'uncertain' || interpreted.outcome === 'partial' || sentButNotFound(record) ? { unsure: true as const } : {}),
    transientBlock: unsent === 'notSent',
    record,
  };
}
