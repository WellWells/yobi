import type { ChangeGate } from './approvedSend';
import { isLineError, LineError } from './errors';
import { rec, text } from './lineTimelineRun';
import type { NativeCommandParams, NativeCommandReply, NativeCommandRequest, NativeCommandSource } from './nativeCommandContract';
import { adaptCommandMessage } from './nativeMessageAdapt';
import { rememberSentPlan } from './sentMessages';

export interface CommandHost {
  source(): Promise<NativeCommandSource>;
  tokens(): Promise<string[]>;
  ownId(): Promise<string>;
  command(req: NativeCommandRequest): Promise<NativeCommandReply>;
  mayGo?: ChangeGate;
}

export interface CommandAnswer {
  value: unknown;
  notes: string[];
}

export function isCommunityChat(type: string): boolean {
  return type === 'open' || type === 'thread';
}

const ASKS_LINE: ReadonlySet<NativeCommandRequest['op']> = new Set(['reactors', 'sender_names', 'members']);

export async function runCommand(host: CommandHost, op: NativeCommandRequest['op'], params: NativeCommandParams, real = false): Promise<CommandAnswer> {
  const source = await host.source();
  const online = real || (ASKS_LINE.has(op) && params.offline !== true);
  const tokens = online && source.source !== 'native' ? await tokensFor(host, real) : [];
  try {
    const reply = await host.command({ op, ...source, ...(tokens.length > 0 ? { tokens } : {}), params });
    if (real) rememberSentPlan(rec(reply.result));
    return { value: reply.result, notes: (reply.notes ?? []).map(adaptCommandMessage) };
  } catch (err) {
    if (!(err instanceof Error)) throw err;
    const message = adaptCommandMessage(err.message);
    if (message === err.message) throw err;
    throw isLineError(err) ? new LineError(err.code, message, err.candidates) : new Error(message);
  }
}

async function tokensFor(host: CommandHost, real: boolean): Promise<string[]> {
  if (real) return host.tokens();
  return host.tokens().catch(() => []);
}

export async function changesAs(host: CommandHost, chatId: string, chatType: string): Promise<string> {
  if (!isCommunityChat(chatType)) return host.ownId();
  const { value } = await runCommand(host, 'send', { to: chatId, text: '.', dryRun: true });
  return text(rec(value).from);
}
