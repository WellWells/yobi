import type { McpRegistry } from '../../mcp';
import type { McpCallNotSentError, McpNotConnectedError } from '../../mcp/mcpRegistry';
import type { McpCallAccess, McpTool } from '../../mcp/mcpTypes';
import { errorText } from '../../../shared/errorText';
import { FlowAbortError } from '../runtime';
import { maskSecrets } from './secretMask';
import { canonicalArguments, formatMcpObservation, isArgumentError, resolveMcpTool, schemaHint, validateMcpArguments } from './mcpTools';
import type { McpAction, McpRuntimeIndex } from './mcpTools';
import { resolveToolContract } from './contractRegistry';
import { decideAction, formatBlocked } from './actionGate';
import type { GoalIntent } from './actionGate';
import { actionId } from './evidenceLedger';
import type { ActionRecord, EvidenceLedger } from './evidenceLedger';
import { resultCheckLine, verificationLine } from './actionOutcome';
import { failedResult, unsentResult } from './toolContracts';
import type {
  Args, DescribedRow, InterpretedResult, ReadCaller, ToolContract, ToolRisk, UnsentReason, VerificationResult,
} from './toolContracts';

export interface McpConfirmRequest {
  kind: 'mcp';
  serverId: string;
  serverName: string;
  toolName: string;
  /** The server's own display name for the tool, if it gave one. */
  toolTitle?: string;
  /** The model's plain description of the change (`McpAction.confirm`), shown above what the program read. */
  summary?: string;
  args: Record<string, unknown>;
  risk?: ToolRisk;
  rows?: DescribedRow[];
  /** Sending and deleting are asked every time, whatever "always allow" says. */
  forceAsk?: boolean;
}

export type McpStage = 'verifying';

export interface McpStepContext {
  index: McpRuntimeIndex;
  registry: McpRegistry;
  ledger: EvidenceLedger;
  runId: string;
  intent: GoalIntent | null;
  /**
   * The user's answers to this run's questions: an explicit "yes, delete it" widens the boundary, and
   * so does picking the first choice when this run was already held back for it (`latestPickedFirst`).
   */
  answers?: readonly string[];
  latestPickedFirst?: boolean;
  gate: { blocked: number; autoContext: number };
  /** No one can review a window this run opens, so nothing that changes things skips confirmation. */
  unattended?: boolean;
  confirm: (request: McpConfirmRequest) => Promise<boolean>;
  /**
   * A change that needs confirming is not confirmed here but handed back as `deferred`: the run
   * pauses with it as a question in the chat, and the approved answer runs it (the owner's bot chat).
   * A list defers only those connectors' changes (the Yobi connector for a `manage` holder); any
   * other change goes to `confirm`, which a bot run answers no.
   */
  deferChanges?: boolean | readonly string[];
  onStage?: (stage: McpStage) => void;
  /** Keeps the pictures a built-in connector's read saved (the metro map) for the answer. */
  keepPictures?: (files: readonly string[]) => Promise<void>;
  /** Keeps lyrics outside the observations and history the model can read. */
  keepDisplayText?: (text: string) => void;
  /** Keeps the files a built-in connector's call wrote (an edited spreadsheet) for the answer. */
  keepDocuments?: (files: readonly string[]) => Promise<void>;
  /** False when the chat cannot receive files: a saved file's observation says so. */
  deliversFiles?: boolean;
  /** What the run may read on this computer, read at each call (its own files grow as it makes them). */
  callAccess?: () => McpCallAccess;
  log: (line: string) => void;
  signal?: AbortSignal;
}

export interface McpStepResult {
  observation: string;
  status: 'ok' | 'error';
  write: boolean;
  /** A change that happened and was not contradicted by its own check. */
  landed: boolean;
  /** Held back only until something is looked at — the identical call may pass afterwards. */
  transientBlock: boolean;
  record?: ActionRecord;
  /** Nothing was sent: this change waits for the user's answer to a question (`deferChanges`). */
  deferred?: McpConfirmRequest;
}

const MAX_AUTO_CONTEXT = 2;

/** Said after a saved file when the chat cannot take one (a LINE official account), whatever the tool promised. */
export const FILES_NOT_DELIVERED = 'This chat cannot receive files: the file stays on the computer. Never describe it as sent or attached.';

/** One registry call, with what the run may read when it is narrowed (a bot run without the local grant). */
function callRegistry(ctx: McpStepContext, serverId: string, name: string, args: Args, replayable: boolean): ReturnType<McpStepContext['registry']['callTool']> {
  const access = ctx.callAccess?.();
  if (access) return ctx.registry.callTool(serverId, name, args, ctx.signal, replayable, access);
  return replayable ? ctx.registry.callTool(serverId, name, args, ctx.signal, true) : ctx.registry.callTool(serverId, name, args, ctx.signal);
}

function withDelivery(observation: string, ctx: McpStepContext, documents: readonly string[] | undefined): string {
  return ctx.deliversFiles === false && documents?.length ? `${observation}
${FILES_NOT_DELIVERED}` : observation;
}
const ARG_CLIP = 2_000;
const TITLE_CLIP = 80;

function clipArgs(args: Args): Args {
  return Object.fromEntries(Object.entries(args).map(([key, value]) => [
    key,
    typeof value === 'string' && value.length > ARG_CLIP ? `${value.slice(0, ARG_CLIP)}…` : value,
  ]));
}

/**
 * A call the registry refused before it reached the server, or null. Read by shape: a runtime
 * import of the registry would pull its whole connection stack in here.
 */
function unsentReason(err: unknown): UnsentReason | null {
  if (!(err instanceof Error)) return null;
  if ((err as Partial<McpCallNotSentError>).notSent === true) return 'notSent';
  if ((err as Partial<McpNotConnectedError>).notConnected === true) return 'notConnected';
  return null;
}

function contractOf(ctx: McpStepContext, serverId: string, name: string): { tool: McpTool; contract: ToolContract } | null {
  const tool = ctx.index.handles.find((handle) => handle.serverId === serverId)?.tools.find((entry) => entry.name === name);
  return tool ? { tool, contract: resolveToolContract(serverId, tool) } : null;
}

/** Lookups a contract makes on its own. Anything that is not a read is refused, not attempted. */
function readerFor(ctx: McpStepContext, serverId: string): ReadCaller {
  return async (name, args) => {
    const found = contractOf(ctx, serverId, name);
    if (!found) return { text: `unknown tool ${name}`, isError: true };
    if (found.contract.risk(args) !== 'read') return { text: `refused: ${name} is not a read`, isError: true };
    try {
      // A read, so the registry may send it again if the server dropped its session.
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
  // No entropy masking: connectors return opaque handles (message ids, SHAs) the model must pass
  // back verbatim. Known prefixes and named credentials are still masked.
  const base = maskSecrets(formatMcpObservation({ text, isError }), false);
  // A server that rejects the arguments reports it rather than throwing, so the schema rides along
  // here — otherwise the model spends a whole turn on `tool_help` to learn names it was just told.
  const shown = failed && !isError ? `ERROR: ${base}` : base;
  return failed && isArgumentError(shown) ? `${shown}${schemaHint(tool)}` : shown;
}

async function runRead(ctx: McpStepContext, serverId: string, tool: McpTool, contract: ToolContract, args: Args): Promise<McpStepResult> {
  try {
    const result = await callRegistry(ctx, serverId, tool.name, args, true);
    const interpreted = contract.interpret(result.text, result.isError, args, ctx.ledger);
    const failed = interpreted.outcome === 'failed';
    if (!failed) {
      ctx.ledger.add(contract.extractFacts?.(args, result.text) ?? []);
      // The arguments go in too: an id a read accepted is an id the server itself vouched for.
      ctx.ledger.addObservation(`${JSON.stringify(args)}\n${result.text}`);
      if (result.displayText) ctx.keepDisplayText?.(result.displayText);
      if (result.pictures?.length) await ctx.keepPictures?.(result.pictures);
      if (result.documents?.length) await ctx.keepDocuments?.(result.documents);
    }
    const observation = observationOf(result.text, result.isError, interpreted, tool);
    return { observation: failed ? observation : withDelivery(observation, ctx, result.documents), status: failed ? 'error' : 'ok', write: false, landed: false, transientBlock: false };
  } catch (err) {
    if (err instanceof FlowAbortError) throw err;
    return { observation: `ERROR: ${errorText(err)}${schemaHint(tool)}`, status: 'error', write: false, landed: false, transientBlock: false };
  }
}

async function recheckPrior(ctx: McpStepContext, prior: ActionRecord): Promise<string[]> {
  ctx.ledger.checked.add(actionId(prior));
  const found = contractOf(ctx, prior.serverId, prior.tool);
  if (prior.outcome !== 'claimed' || !found?.contract.verify) return [];
  ctx.onStage?.('verifying');
  let result: VerificationResult;
  try {
    result = await found.contract.verify(prior.args, prior.at, ctx.ledger, readerFor(ctx, prior.serverId));
  } catch (err) {
    if (err instanceof FlowAbortError) throw err;
    result = { status: 'unavailable', evidence: errorText(err) };
  }
  prior.verification = result;
  return [`PRIOR ACTION CHECK: ${verificationLine(result)}`];
}

export async function executeMcpProposal(
  ctx: McpStepContext,
  action: McpAction,
  step: number,
  signature: string,
): Promise<McpStepResult> {
  const resolved = resolveMcpTool(ctx.index, action.server, action.name);
  if (!resolved) {
    return { observation: `ERROR: Unknown MCP tool ${action.server}/${action.name}`, status: 'error', write: false, landed: false, transientBlock: false };
  }
  const { serverId, tool } = resolved;
  const args = canonicalArguments(tool, action.arguments);
  const contract = resolveToolContract(serverId, tool);
  const risk = contract.risk(args);
  const write = risk !== 'read';

  const argCheck = validateMcpArguments(tool, args);
  if (!argCheck.ok) {
    return { observation: `ERROR: ${argCheck.error}${schemaHint(tool)}`, status: 'error', write, landed: false, transientBlock: false };
  }
  const refused = write ? await contract.precheck?.(args) : null;
  if (refused) {
    return { observation: `ERROR: ${refused}`, status: 'error', write, landed: false, transientBlock: false };
  }
  if (!write) return runRead(ctx, serverId, tool, contract, args);

  const read = readerFor(ctx, serverId);
  const decide = () => decideAction({
    serverId, tool, args, contract, ledger: ctx.ledger, intent: ctx.intent, blockedSoFar: ctx.gate.blocked, signature,
    runId: ctx.runId,
    ...(ctx.answers ? { answers: ctx.answers } : {}),
    ...(ctx.latestPickedFirst ? { latestPickedFirst: true } : {}),
  });
  let decision = decide();
  while (decision.verdict === 'needs' && ctx.gate.autoContext < MAX_AUTO_CONTEXT) {
    ctx.gate.autoContext += 1;
    for (const need of decision.needs) await read(need.tool, need.args);
    decision = decide();
  }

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
    label: contract.label?.(args, ctx.ledger) ?? tool.name,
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
    ctx.gate.blocked += 1;
    const record: ActionRecord = {
      ...base,
      verdict: 'blocked',
      ...(crossed ? { boundary: crossed } : {}),
      reasons: reasons.map(({ code, message }) => ({ code, message })),
      ...(prior ? {
        recheck: {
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

  const declared = contract.confirm(args);
  const policy = declared === 'never' && ctx.unattended ? 'ask' : declared;
  let confirmed: ActionRecord['confirmed'] = 'auto';
  if (policy !== 'never') {
    const serverName = ctx.index.byHandle.get(action.server)?.serverName ?? action.server;
    const request: McpConfirmRequest = {
      kind: 'mcp', serverId, serverName, toolName: tool.name, ...(serverTitle ? { toolTitle: serverTitle } : {}),
      ...(action.confirm ? { summary: action.confirm } : {}), args, risk,
      rows: contract.describe?.(args, ctx.ledger) ?? [],
      forceAsk: policy === 'always',
    };
    // Recorded nowhere: nothing happened yet, and approving it later runs it through this gate again.
    if (ctx.deferChanges === true || (Array.isArray(ctx.deferChanges) && ctx.deferChanges.includes(serverId))) {
      return { observation: '', status: 'ok', write: true, landed: false, transientBlock: false, deferred: request };
    }
    confirmed = await ctx.confirm(request) ? 'approved' : 'denied';
  }
  if (confirmed === 'denied') {
    const record: ActionRecord = { ...base, confirmed };
    ctx.ledger.actions.push(record);
    // An unattended run has nobody to approve it, so nobody declined: saying so had the model tell
    // the user they had refused a change they were never asked about.
    return {
      observation: ctx.unattended
        ? 'ERROR: Nothing was sent: this change cannot be approved from this chat. Do not retry it — tell the user it was not made and finish.'
        : 'ERROR: The user declined this write operation. Do not retry it — take a different approach or finish.',
      status: 'error', write: true, landed: false, transientBlock: false, record,
    };
  }

  let text: string;
  let isError: boolean;
  let documents: readonly string[] | undefined;
  let unsent: UnsentReason | null = null;
  try {
    const result = await callRegistry(ctx, serverId, tool.name, args, false);
    text = result.text;
    isError = result.isError;
    if (!isError && result.documents?.length) {
      documents = result.documents;
      await ctx.keepDocuments?.(result.documents);
    }
  } catch (err) {
    if (err instanceof FlowAbortError) throw err;
    text = errorText(err);
    isError = true;
    unsent = unsentReason(err);
  }
  let interpreted: InterpretedResult;
  if (unsent) interpreted = unsentResult(text, tool.name, unsent);
  else if (isError && !text) interpreted = failedResult('', tool.name);
  else interpreted = contract.interpret(text, isError, args, ctx.ledger);
  const record: ActionRecord = {
    ...base,
    confirmed,
    outcome: interpreted.outcome,
    ...(interpreted.failure ? { failure: interpreted.failure } : {}),
    summary: interpreted.summary,
    ...(interpreted.notice ? { notice: interpreted.notice } : {}),
  };
  const lines = [withDelivery(observationOf(text, isError, interpreted, tool), ctx, documents), resultCheckLine(interpreted)];
  if (interpreted.outcome === 'claimed' && contract.verify) {
    ctx.onStage?.('verifying');
    try {
      record.verification = await contract.verify(args, base.at, ctx.ledger, read);
    } catch (err) {
      if (err instanceof FlowAbortError) throw err;
      record.verification = { status: 'unavailable', evidence: errorText(err) };
    }
    lines.push(verificationLine(record.verification));
  }
  ctx.ledger.actions.push(record);
  const failed = interpreted.outcome === 'failed';
  return {
    observation: lines.filter(Boolean).join('\n'),
    status: failed ? 'error' : 'ok',
    write: true,
    landed: !failed && record.verification?.status !== 'not_found',
    // Nothing reached the server, so the identical call may be proposed, and confirmed, again.
    // Not when the server is down: another confirmation would buy a call that cannot go anywhere.
    transientBlock: unsent === 'notSent',
    record,
  };
}
