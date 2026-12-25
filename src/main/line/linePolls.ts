import type { ChangeGate } from './approvedSend';
import { isLineError, LineError } from './errors';
import { goQuote } from './lineGoText';
import { argOf, boolArg, invalid, limitArg, stringArg } from './lineArgs';
import { TOOL_WORDS } from './lineNotes';
import type { TimelineChat } from './lineTimeline';
import type { TimelineAnswer } from './lineTimelineRead';
import { checkTimelineId, rec, text, TIMELINE_PAUSE_MS } from './lineTimelineRun';
import { duplicateWarning, TimelineLog, timelineKey, type TimelineDup } from './lineTimelineWrite';
import { parseLineTime } from './lineTimeRange';
import { adaptTimelineMessage } from './nativeMessageAdapt';
import type { NativeClientEnv } from './nativeContract';
import {
  isPollWrite,
  type NativePollOp,
  type NativePollParams,
  type NativePollReply,
  type NativePollRequest,
  type NativeSourceFields,
} from './nativeAccountsContract';
import type { LineReader } from './reader';

export interface PollHost {
  chat(arg: string, write: boolean, tool: string): Promise<TimelineChat>;
  names(): Promise<Record<string, string>>;
  credentials(): Promise<{ ownMid: string; tokens: string[] }>;
  source(): NativeSourceFields;
  clientEnv(): NativeClientEnv;
  poll(req: NativePollRequest): Promise<NativePollReply>;
  storeDir(): Promise<string>;
  now(): number;
  pause(ms: number): Promise<void>;
  mayGo?: ChangeGate;
}

type Args = Record<string, unknown>;

interface PollCall {
  op: NativePollOp;
  chat: string;
  tool: string;
  params: NativePollParams;
}

interface PollReply {
  chat: TimelineChat;
  result: unknown;
  notes: string[];
}

export const LINE_POLL_TOOL_NAMES: ReadonlySet<string> = new Set([
  TOOL_WORDS.polls, TOOL_WORDS.pollsAdd, TOOL_WORDS.pollsVote, TOOL_WORDS.pollsChange, TOOL_WORDS.pollsDelete,
]);

export function pollChat(reader: Pick<LineReader, 'resolveChatInfo'>, arg: string, write: boolean, tool: string): TimelineChat {
  if (arg.trim() === '') throw invalid(`${tool} needs a group: a chat_id or the group's name`);
  const c = reader.resolveChatInfo(arg, write);
  const chat: TimelineChat = { chat_id: c.chat_id, name: c.name, type: c.type };
  if (c.chat_id.startsWith('c')) return chat;
  const why = c.chat_id.startsWith('m') || c.chat_id.startsWith('t') ? 'polls in open chats are not supported' : 'only groups have polls';
  throw new LineError('INVALID_ARGUMENT', `${tool} works in groups only; ${goQuote(c.name || c.chat_id)} is a ${c.type || 'non-group'} chat: ${why}`, [chat]);
}

function adaptError(err: unknown): unknown {
  if (!(err instanceof Error)) return err;
  const message = adaptTimelineMessage(err.message);
  if (message === err.message) return err;
  return isLineError(err) ? new LineError(err.code, message, err.candidates) : new Error(message);
}

async function runPoll(host: PollHost, call: PollCall): Promise<PollReply> {
  const write = isPollWrite(call.op);
  const chat = await host.chat(call.chat, write, call.tool);
  const source = host.source();
  const native = source.source === 'native';
  const { ownMid, tokens } = native ? { ownMid: '', tokens: [] } : await host.credentials();
  const names = write ? undefined : await host.names();
  const req: NativePollRequest = {
    op: call.op, chatId: chat.chat_id, chatName: chat.name, chatType: chat.type, ownMid,
    ...(native ? {} : { tokens }), ...(names ? { names } : {}), clientEnv: host.clientEnv(), params: call.params, ...source,
  };
  if (write && call.params.dryRun !== true) host.mayGo?.(source.account ?? ownMid, chat.chat_id);
  try {
    const reply = await host.poll(req);
    return { chat, result: reply.result, notes: (reply.notes ?? []).map(adaptTimelineMessage) };
  } catch (err) {
    throw adaptError(err);
  }
}

function given(value: unknown): boolean {
  return value !== undefined && value !== null && value !== '';
}

function toArg(args: Args, tool: string): string {
  const to = stringArg(argOf(args, 'to', 'chat', 'chat_id')).trim();
  if (!to) throw invalid(`${tool} requires ${TOOL_WORDS.to} <chat_id|exact-name>`);
  return to;
}

function pollId(args: Args, tool: string, required: boolean): string {
  const raw = argOf(args, 'id', 'poll_id');
  if (!given(raw)) {
    if (required) throw invalid(`${tool} requires ${TOOL_WORDS.id} <poll id>`);
    return '';
  }
  if (typeof raw !== 'string') throw invalid(`${TOOL_WORDS.id} needs a poll id as a string, exactly as ${TOOL_WORDS.polls} gives it`);
  const id = raw.trim();
  checkTimelineId(TOOL_WORDS.id, id);
  return id;
}

function choicesArg(value: unknown): string[] {
  if (!given(value)) return [];
  return (Array.isArray(value) ? value : [value]).map((entry) => {
    if (typeof entry !== 'string' && typeof entry !== 'number') throw invalid(`${TOOL_WORDS.choices} takes the choices as strings`);
    return String(entry).trim();
  }).filter((entry) => entry !== '');
}

const IMAGES_FORM = `${TOOL_WORDS.images} takes {"N": path}: a JPEG or PNG photo for the Nth choice, like {"1": "cat.jpg"}`;

function imagesArg(value: unknown): Record<string, string> | undefined {
  if (!given(value)) return undefined;
  if (typeof value !== 'object' || Array.isArray(value)) throw invalid(IMAGES_FORM);
  const out: Record<string, string> = {};
  for (const [key, file] of Object.entries(value as Record<string, unknown>)) {
    if (!/^[1-9]\d*$/.test(key.trim()) || typeof file !== 'string' || !file.trim()) throw invalid(`${IMAGES_FORM}; got ${JSON.stringify(key)}`);
    out[String(Number(key.trim()))] = file.trim();
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function setting(args: Args, name: string): boolean | undefined {
  return given(args[name]) ? boolArg(args[name], name) : undefined;
}

function deadlineArg(args: Args, edit: boolean): Pick<NativePollParams, 'deadline' | 'noDeadline'> {
  const value = stringArg(args.deadline).trim();
  if (!value) return {};
  if (edit && value.toLowerCase() === 'none') return { noDeadline: true };
  return { deadline: parseLineTime(value, true) * 1000 };
}

function dryRunArg(args: Args): boolean {
  return boolArg(args.dry_run, 'dry_run');
}

async function getPolls(host: PollHost, args: Args): Promise<TimelineAnswer> {
  const tool = TOOL_WORDS.polls;
  const chat = stringArg(argOf(args, 'chat', 'chat_id')).trim();
  if (!chat) throw invalid(`${tool} requires a group: a chat_id or name`);
  const id = pollId(args, tool, false);
  const limit = limitArg(args.limit);
  const ids = boolArg(args.ids, 'ids');
  const params: NativePollParams = { ...(id ? { id } : {}), ...(!id && limit > 0 ? { limit } : {}), ...(ids ? { ids: true } : {}) };
  const reply = await runPoll(host, { op: id ? 'get' : 'list', chat, tool, params });
  return { value: reply.result, notes: reply.notes };
}

async function addPoll(host: PollHost, args: Args): Promise<TimelineAnswer> {
  const tool = TOOL_WORDS.pollsAdd;
  const to = toArg(args, tool);
  const images = imagesArg(args.images);
  const params: NativePollParams = {
    title: stringArg(args.title),
    choices: choicesArg(args.choices),
    ...(images ? { images } : {}),
    ...(boolArg(args.date, 'date') ? { date: true } : {}),
    ...(boolArg(args.multiple, 'multiple') ? { multiple: true } : {}),
    ...(boolArg(args.anonymous, 'anonymous') ? { anonymous: true } : {}),
    ...(boolArg(args.allow_add, 'allow_add') ? { allowAdd: true } : {}),
    ...deadlineArg(args, false),
  };
  const dryRun = dryRunArg(args);
  const allowDuplicate = boolArg(args.allow_duplicate, 'allow_duplicate');
  const preview = await runPoll(host, { op: 'add', chat: to, tool, params: { ...params, dryRun: true } });
  const chatId = preview.chat.chat_id;
  const plan = rec(preview.result);
  const title = text(plan.title);
  const choices = Array.isArray(plan.choices) ? plan.choices.map(text) : [];
  const key = timelineKey('poll_add', '', [title, ...choices].join('\0'));
  const dup: TimelineDup = { what: 'the same poll', check: `line polls ${chatId}` };
  const dir = await host.storeDir();
  const clock = { host };
  if (dryRun) {
    const warning = allowDuplicate ? '' : await duplicateWarning(clock, dir, chatId, 'poll_add', key, dup);
    return { value: preview.result, notes: [...preview.notes, ...(warning ? [warning] : [])] };
  }
  const log = new TimelineLog(clock, dir, { to: chatId, action: 'poll_add', sha256: key, length: [...title].length });
  await log.claim(allowDuplicate ? null : dup);
  await host.pause(TIMELINE_PAUSE_MS);
  return finishWrite(host, log, { op: 'add', chat: chatId, tool, params }, 'poll_id');
}

async function finishWrite(host: PollHost, log: TimelineLog, call: PollCall, idKey: string): Promise<TimelineAnswer> {
  const notes: string[] = [];
  try {
    const reply = await runPoll(host, call);
    notes.push(...reply.notes);
    await log.finish(undefined, idKey ? text(rec(reply.result)[idKey]) : '', notes);
    return { value: reply.result, notes };
  } catch (err) {
    await log.finish(err, '', notes);
    throw err;
  }
}

async function writeById(host: PollHost, args: Args, op: NativePollOp, tool: string, params: NativePollParams): Promise<TimelineAnswer> {
  const to = toArg(args, tool);
  if (dryRunArg(args)) {
    const reply = await runPoll(host, { op, chat: to, tool, params: { ...params, dryRun: true } });
    return { value: reply.result, notes: reply.notes };
  }
  const chat = await host.chat(to, true, tool);
  const log = new TimelineLog({ host }, await host.storeDir(), { to: chat.chat_id, action: `poll_${op}`, message_id: text(params.id) });
  await log.claim(null);
  return finishWrite(host, log, { op, chat: chat.chat_id, tool, params }, '');
}

async function votePoll(host: PollHost, args: Args): Promise<TimelineAnswer> {
  const tool = TOOL_WORDS.pollsVote;
  toArg(args, tool);
  const id = pollId(args, tool, true);
  const choices = choicesArg(args.choices);
  if (choices.length === 0) throw invalid(`${tool} requires ${TOOL_WORDS.choices}: a choice id or a choice's exact text (several for a poll that takes several)`);
  return writeById(host, args, 'vote', tool, { id, choices });
}

const CHANGES = ['add_choice', 'edit', 'share', 'close'] as const;
const EDIT_FIELDS = ['title', 'choices', 'images', 'multiple', 'anonymous', 'allow_add', 'deadline'] as const;

async function changePoll(host: PollHost, args: Args): Promise<TimelineAnswer> {
  const tool = TOOL_WORDS.pollsChange;
  const action = stringArg(args.action).trim();
  if (!(CHANGES as readonly string[]).includes(action)) throw invalid(`${tool} requires action: add_choice, edit, share or close`);
  toArg(args, tool);
  const id = pollId(args, tool, true);
  const allowed: readonly string[] = action === 'edit' ? EDIT_FIELDS : action === 'add_choice' ? ['choices', 'images'] : [];
  const stray = EDIT_FIELDS.find((field) => !allowed.includes(field) && given(args[field]));
  if (stray) throw invalid(`${stray} does not go with action ${action}`);
  const op = action as NativePollOp;
  if (action === 'share' || action === 'close') return writeById(host, args, op, tool, { id });
  const choices = choicesArg(args.choices);
  const images = imagesArg(args.images);
  if (action === 'add_choice') {
    if (choices.length === 0) throw invalid(`${tool} with action add_choice requires ${TOOL_WORDS.choices}: the new choices' texts`);
    return writeById(host, args, op, tool, { id, choices, ...(images ? { images } : {}) });
  }
  if (images && choices.length === 0) throw invalid(`${TOOL_WORDS.images} goes with the new ${TOOL_WORDS.choices} list`);
  const params: NativePollParams = {
    id,
    ...(given(args.title) ? { title: stringArg(args.title) } : {}),
    ...(choices.length > 0 ? { choices } : {}),
    ...(images ? { images } : {}),
    ...Object.fromEntries((['multiple', 'anonymous', 'allow_add'] as const).flatMap((name) => {
      const value = setting(args, name);
      return value === undefined ? [] : [[name === 'allow_add' ? 'allowAdd' : name, value]];
    })),
    ...deadlineArg(args, true),
  };
  if (Object.keys(params).length === 1) {
    throw invalid(`${tool} with action edit has nothing to change: give title, ${TOOL_WORDS.choices}, multiple, anonymous, allow_add or deadline (none removes it)`);
  }
  return writeById(host, args, op, tool, params);
}

async function deletePoll(host: PollHost, args: Args): Promise<TimelineAnswer> {
  const tool = TOOL_WORDS.pollsDelete;
  toArg(args, tool);
  return writeById(host, args, 'delete', tool, { id: pollId(args, tool, true) });
}

const CALLS: Readonly<Record<string, (host: PollHost, args: Args) => Promise<TimelineAnswer>>> = {
  [TOOL_WORDS.polls]: getPolls,
  [TOOL_WORDS.pollsAdd]: addPoll,
  [TOOL_WORDS.pollsVote]: votePoll,
  [TOOL_WORDS.pollsChange]: changePoll,
  [TOOL_WORDS.pollsDelete]: deletePoll,
};

export async function callLinePollTool(host: PollHost, name: string, args: Args, mayGo?: ChangeGate): Promise<TimelineAnswer> {
  const call = Object.hasOwn(CALLS, name) ? CALLS[name] : undefined;
  if (!call) throw invalid(`unknown LINE poll tool: ${name}`);
  return call(mayGo ? { ...host, mayGo } : host, args);
}
