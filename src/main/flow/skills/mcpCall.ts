import { BUILTIN_LYRICS_SERVER_ID, connectorTitle, connectorToolTitle } from '../../../shared/builtinConnectors';
import { BUILTIN_LINE_SERVER_ID } from '../../../shared/types';
import { FLAT_HITS_ARG } from '../../line/lineOutput';
import type { McpToolResult } from '../../mcp/mcpTypes';
import { clipLine } from '../../../shared/textBudget';
import {
  MCP_OUTPUT_MAX_CHARS,
  effectiveMcpAccess,
  interpolateMcpArguments,
  mcpStepRefusal,
  parseMcpArguments,
  storedMcpAccess,
  type McpArgumentsResult,
} from '../../../shared/mcpFlowStep';
import { sendLog } from '../../helpers';
import { getLangCache, localizeUserFacingError, t } from '../../i18n';
import { getMcpRegistry } from '../../mcp';
import {
  connectStepServer,
  findStepServer,
  liveTools,
  mcpToolAccess,
  needsSignIn,
  type McpStepRegistry,
} from '../../mcp/flowTools';
import { failureWords } from '../agent/toolContracts';
import { FlowUserError } from '../userError';
import { envelope } from './dataSources';

const ERROR_DETAIL_MAX = 300;

function argumentsError(result: Exclude<McpArgumentsResult, { ok: true }>): FlowUserError {
  return result.reason === 'notObject'
    ? new FlowUserError('flow.error.mcpArgsNotObject', {}, 'The arguments must be a JSON object, like {"query": "…"}')
    : new FlowUserError('flow.error.mcpArgsInvalid', {}, 'The arguments are not valid JSON');
}

export function resolveMcpArguments(template: string, context: ReadonlyMap<string, string>): string {
  const result = interpolateMcpArguments(template, (name) => context.get(name) ?? '');
  if (!result.ok) throw argumentsError(result);
  return JSON.stringify(result.value);
}

function readsAsNotConnected(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && ('notConnected' in err || 'notSent' in err));
}

function clipOutput(text: string): { output: string; truncated: boolean } {
  if (text.length <= MCP_OUTPUT_MAX_CHARS) return { output: text, truncated: false };
  const note = t(getLangCache(), 'flow.skill.mcp.truncated', {
    shown: String(MCP_OUTPUT_MAX_CHARS),
    total: String(text.length),
  });
  return { output: `${text.slice(0, MCP_OUTPUT_MAX_CHARS)}\n\n${note}`, truncated: true };
}

function callArguments(serverId: string, toolName: string, args: Record<string, unknown>): Record<string, unknown> {
  return serverId === BUILTIN_LINE_SERVER_ID && toolName === 'line_search_messages' ? { ...args, [FLAT_HITS_ARG]: true } : args;
}

export async function execMcp(
  config: Record<string, string>,
  signal?: AbortSignal,
  registry: McpStepRegistry | null = getMcpRegistry(),
  onDisplayText?: (text: string) => void,
): Promise<string> {
  const serverRef = (config.server ?? '').trim();
  const toolName = (config.tool ?? '').trim();
  const say = (key: string): string => t(getLangCache(), key);
  if (!serverRef || !toolName) {
    throw new FlowUserError('flow.error.mcpNotPicked', {}, 'No connector or tool is picked on this step');
  }
  const found = registry ? findStepServer(registry.listServers(), serverRef) : undefined;
  if (!registry || !found) {
    const missing = connectorTitle({ id: serverRef, name: serverRef }, say);
    throw new FlowUserError('flow.error.mcpServerMissing', { server: missing }, `Connector "${serverRef}" is not set up in Settings`);
  }
  const server = await connectStepServer(registry, found, signal);
  const name = server.name;
  const serverTitle = connectorTitle(server, say);
  if (server.status !== 'connected') {
    if (needsSignIn(server)) {
      throw new FlowUserError('flow.error.mcpSignIn', { server: serverTitle }, `${name} needs to be signed in again in Settings`);
    }
    throw new FlowUserError('flow.error.mcpNotConnected', { server: serverTitle }, `${name} could not be connected`);
  }

  const tool = liveTools(registry, server.id).find((entry) => entry.name === toolName);
  if (!tool) {
    throw new FlowUserError('flow.error.mcpToolMissing', { tool: toolName, server: serverTitle }, `${name} has no tool "${toolName}"`);
  }
  const toolTitle = connectorToolTitle(server.id, tool, say);
  const parsed = parseMcpArguments(config.arguments ?? '');
  if (!parsed.ok) throw argumentsError(parsed);
  const args = parsed.value;

  const stored = storedMcpAccess(config.access);
  const live = mcpToolAccess(server.id, tool, args);
  const refusal = mcpStepRefusal(stored, live, config.__botRun === '1');
  if (refusal === 'botWrite') {
    sendLog(`🔒 [Flow] mcp: ${name} → ${toolName} (${live}) refused for a bot-started run`);
    throw new FlowUserError('flow.error.mcpBotWrite', { tool: toolTitle, server: serverTitle }, `A bot message cannot run ${toolName} on ${name}: it changes data`);
  }
  if (refusal === 'unconfirmedDelete') {
    sendLog(`🔒 [Flow] mcp: ${name} → ${toolName} deletes, but the step was saved as ${stored ?? 'unclassified'}`);
    throw new FlowUserError('flow.error.mcpDeleteUnconfirmed', { tool: toolTitle }, `${toolName} deletes data, which this step was not saved for`);
  }
  const access = effectiveMcpAccess(stored, live);
  sendLog(`🔌 [Flow] mcp: ${name} → ${toolName} (${access})`);

  let result: McpToolResult;
  try {
    result = await registry.callTool(server.id, toolName, callArguments(server.id, toolName, args), signal, access === 'read');
  } catch (err) {
    if (signal?.aborted || !readsAsNotConnected(err)) throw err;
    throw new FlowUserError('flow.error.mcpNotConnected', { server: serverTitle }, `${name} could not be connected`);
  }
  if (result.isError) {
    const detail = clipLine(failureWords(result.text).replace(/\s+/g, ' ').trim(), ERROR_DETAIL_MAX);
    const said = localizeUserFacingError(detail, getLangCache());
    throw new FlowUserError('flow.error.mcpToolError', { tool: toolTitle, detail: said }, `${toolName} reported an error: ${detail}`);
  }
  if (server.id === BUILTIN_LYRICS_SERVER_ID && toolName === 'lyrics_find' && onDisplayText) {
    const { title, message } = JSON.parse(result.text) as { title?: string; message?: string };
    const reply = result.displayText || message;
    if (reply) {
      onDisplayText(reply);
      return envelope(title || message || serverTitle, { truncated: '0' });
    }
  }
  const { output, truncated } = clipOutput(result.text);
  return envelope(output, { truncated: truncated ? '1' : '0' });
}
