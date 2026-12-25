import { createHash } from 'node:crypto';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { LINE_TEXT_MAX } from '../../shared/botMessageLimits';
import { matchRecipient, namesEveryone, namesSelf, normalizeRecipientName } from '../../shared/botRecipients';
import type { RecipientDirectory, RecipientEntry } from '../../shared/botRecipients';
import { BOT_PLATFORM_NAMES } from '../../shared/types';
import type { BotPlatform } from '../../shared/types';
import { CutOffError, NOTHING_SENT, wasNeverSent, wasPartlySent } from '../botChat/partlySent';
import { FlowUserError } from '../flow/userError';
import { markdownToLineText } from '../line/format';
import { approvedFacts } from '../mcp/approvedFacts';
import { AnswerLostError, ToolError } from '../mcp/inProcessServer';
import { ALSO_NAMED, ENUM_ALIASES } from '../mcp/schemaAliases';

export type SendPlatform = Exclude<BotPlatform, 'lineSelf'>;
export const SEND_PLATFORMS: readonly SendPlatform[] = ['telegram', 'line', 'discord', 'slack'];

export interface YobiSendDeps {
  sendChats: () => Promise<RecipientDirectory>;
  botStatus: (platform: SendPlatform) => string | null;
  ready: (platform: SendPlatform) => Promise<void>;
  sendToChat: (platform: SendPlatform, chatId: string, text: string, signal: AbortSignal) => Promise<void>;
}

export type SendChat = RecipientEntry & { platform: SendPlatform };

export type ApprovedBotSend = Readonly<{ platform: SendPlatform; chatId: string }>;

const SEND_TEXT_MAX = 10_000;

export const YOBI_SEND_TOOLS: Tool[] = [
  {
    name: 'yobi_send_message',
    description: 'Send a text to one chat paired with a Yobi bot (Telegram, LINE, Discord, Slack): the user\'s own phone (to = "me"), or a person or channel by name. '
      + 'The user reads it, can change it and approves it before it goes. Text only; not from a bot\'s own chat. LINE groups and LINE friends: line_send.',
    inputSchema: {
      type: 'object',
      properties: {
        to: { type: 'string', description: '"me", or the name as the user said it. One chat', [ALSO_NAMED]: ['recipient', 'chat', 'name', 'chat_name', 'user'] },
        message: { type: 'string', description: 'The whole text, as the other side reads it. Markdown is fine', [ALSO_NAMED]: ['text', 'content', 'body'] },
        platform: {
          type: 'string',
          enum: [...SEND_PLATFORMS],
          description: 'Only when the user named one',
          [ENUM_ALIASES]: { tg: 'telegram', line_official: 'line', line_oa: 'line', dc: 'discord' },
          [ALSO_NAMED]: ['bot', 'app', 'service', 'channel'],
        },
      },
      required: ['to', 'message'],
    },
    annotations: { title: 'Send a message with a bot', readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  },
];

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function sendableChats(dir: RecipientDirectory): SendChat[] {
  return dir.entries.filter((entry): entry is SendChat => (
    !entry.live && (SEND_PLATFORMS as readonly BotPlatform[]).includes(entry.platform)));
}

export function overTextMax(platform: SendPlatform, text: string): number | null {
  if (platform === 'line') return markdownToLineText(text).length > LINE_TEXT_MAX ? LINE_TEXT_MAX : null;
  return text.length > SEND_TEXT_MAX ? SEND_TEXT_MAX : null;
}

const NAMED_AT_MOST = 8;

function notSent(why: string): string {
  return `${NOTHING_SENT}${why}`;
}

function askedPlatform(args: Record<string, unknown>): BotPlatform | null | 'unknown' {
  const word = str(args.platform).trim().toLowerCase();
  if (!word) return null;
  if (word === 'line_pc' || word === 'linepc' || word === 'lineself') return 'lineSelf';
  return SEND_PLATFORMS.find((platform) => platform === word) ?? 'unknown';
}

const TAG_RE = /#[0-9a-f]{6}$/;

function chatTag(chat: SendChat): string {
  return `#${createHash('sha256').update(`${chat.platform}:${chat.id}`).digest('hex').slice(0, 6)}`;
}

function chatsNamed(dir: RecipientDirectory, to: string, platforms: readonly SendPlatform[]): SendChat[] {
  const only: RecipientDirectory = { ...dir, entries: sendableChats(dir) };
  const found = platforms.flatMap((platform) => {
    const match = matchRecipient(to, platform, only);
    return (match.kind === 'entry' ? [match.entry] : match.kind === 'ambiguous' ? match.candidates : []) as SendChat[];
  });
  const exact = namesSelf(to) ? [] : found.filter((chat) => chat.keys.includes(normalizeRecipientName(to)));
  return exact.length > 0 ? exact : found;
}

export function chatWord(dir: RecipientDirectory, chat: SendChat): string {
  if (chat.label === chat.id) return `unnamed chat ${chatTag(chat)}`;
  const named = namesSelf(chat.label) ? [] : chatsNamed(dir, chat.label, [chat.platform]);
  return named.length === 1 && named[0]!.id === chat.id ? chat.label : `${chat.label} ${chatTag(chat)}`;
}

export function sendChatNamed(dir: RecipientDirectory, args: Record<string, unknown>): SendChat | string {
  const chats = sendableChats(dir);
  const on = SEND_PLATFORMS.filter((platform) => dir.connected[platform]).map((platform) => BOT_PLATFORM_NAMES[platform]).join(', ');
  if (chats.length === 0) return notSent(`No chat is paired with a Yobi bot that is on (${on || 'none is'}). The user turns a bot on, or sets one up and pairs their chat, in Settings › Bot integrations.`);
  const asked = askedPlatform(args);
  if (asked === 'lineSelf') return notSent('LINE PC writes as the user: use line_send of the LINE connector for that.');
  if (asked === 'unknown') return notSent(`platform must be one of: ${SEND_PLATFORMS.join(', ')}.`);
  if (asked && !chats.some((chat) => chat.platform === asked)) {
    const name = BOT_PLATFORM_NAMES[asked];
    return notSent(`${dir.connected[asked] ? `No chat is paired with the ${name} bot` : `The ${name} bot is off`}. The user sees to that in Settings › Bot integrations.`);
  }
  const to = str(args.to).trim();
  if (!to) return notSent('to must name a chat: "me", or the name of a paired person or channel.');
  if (namesEveryone(to)) return notSent('A message goes to one chat at a time. Ask the user which one; a flow can send to everyone.');

  const platforms = asked ? [asked] : SEND_PLATFORMS;
  const tag = TAG_RE.exec(to)?.[0];
  const tagged = tag ? chats.find((chat) => platforms.includes(chat.platform) && chatTag(chat) === tag) : undefined;
  if (tagged) return tagged;
  const picked = chatsNamed(dir, to, platforms);
  if (namesSelf(to) && picked.length > 0) {
    const own = picked.find((chat) => chat.self);
    if (own) return own;
    const on = [...new Set(picked.map((chat) => BOT_PLATFORM_NAMES[chat.platform]))].join(', ');
    return notSent(`Nobody paired (on ${on}) is marked as the user. Ask the user for the name their chat has there, or to mark their own account in Settings › Bot integrations.`);
  }
  if (picked.length === 1) return picked[0]!;
  if (picked.length === 0) {
    const line = asked === 'line' || (!asked && dir.connected.line);
    return notSent(`No chat paired with ${asked ? `the ${BOT_PLATFORM_NAMES[asked]} bot` : `a bot that is on (${on})`} is named "${to.slice(0, 80)}". Ask the user for the name as it stands in Settings › Bot integrations.`
      + (line ? ' A LINE group or LINE friend is reached with line_send, not with a bot.' : ''));
  }
  const names = picked.slice(0, NAMED_AT_MOST).map((chat) => `"${chatWord(dir, chat)}" (${BOT_PLATFORM_NAMES[chat.platform]})`).join(', ');
  return notSent(`"${to.slice(0, 80)}" fits several chats: ${names}. Ask the user which one, then pass its name as written here, and its platform.`);
}

export interface SendPlan {
  entry: SendChat;
  text: string;
}

function textProblem(platform: SendPlatform, text: string): string | null {
  if (!text.trim()) return notSent('message is empty.');
  const max = overTextMax(platform, text);
  return max === null ? null : notSent(`The text is too long: ${BOT_PLATFORM_NAMES[platform]} gets at most ${max} characters here${platform === 'line' ? ', counted as LINE shows them (a table grows)' : ''}. Shorten it.`);
}

const MAY_SEND = new Set<string | null>(['running', 'starting', 'reconnecting', null]);

function notConnected(platform: SendPlatform): string {
  return notSent(`The ${BOT_PLATFORM_NAMES[platform]} bot is on but not connected. The user checks it in Settings › Bot integrations.`);
}

export async function planSend(deps: YobiSendDeps, args: Record<string, unknown>, caller: { bot?: BotPlatform }): Promise<SendPlan | string> {
  if (caller.bot) return notSent('A request from a bot\'s chat cannot write to another chat. The user can ask for it in Yobi on the computer.');
  const entry = sendChatNamed(await deps.sendChats(), args);
  if (typeof entry === 'string') return entry;
  if (!MAY_SEND.has(deps.botStatus(entry.platform))) return notConnected(entry.platform);
  const text = str(args.message);
  return textProblem(entry.platform, text) ?? { entry, text };
}

const NEVER_LEFT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EACCES', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT']);
const NO_ANSWER_NAMES = new Set(['HttpError', 'TimeoutError', 'AbortError']);
const NO_ANSWER_CODES = new Set(['ECONNRESET', 'EPIPE', 'ETIMEDOUT', 'ECONNABORTED', 'UND_ERR_SOCKET', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT']);

function answerUnknown({ status, error_code }: { status?: unknown; error_code?: unknown }): boolean {
  const code = Number(status ?? error_code);
  return code >= 500 || (code >= 200 && code < 300);
}

function chain(err: unknown, depth = 0): Array<{ name?: unknown; code?: unknown; status?: unknown; error_code?: unknown }> {
  if (!err || typeof err !== 'object' || depth > 4) return [];
  const { cause, error } = err as { cause?: unknown; error?: unknown };
  return [err, ...chain(cause, depth + 1), ...chain(error, depth + 1)];
}

function maybeThere(err: unknown, signal: AbortSignal): boolean {
  if (err instanceof FlowUserError || wasNeverSent(err) || (signal.aborted && err === signal.reason)) return false;
  if (err instanceof CutOffError) return true;
  const links = chain(err);
  if (links.some(({ code }) => NEVER_LEFT.has(String(code)))) return false;
  return links.some((link) => NO_ANSWER_NAMES.has(String(link.name)) || NO_ANSWER_CODES.has(String(link.code)) || answerUnknown(link));
}

export async function sendMessage(deps: YobiSendDeps, args: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
  const held = approvedFacts<ApprovedBotSend>();
  if (!held) throw new ToolError('not_approved', notSent('The user approved no chat for it. Propose the message again.'));
  await deps.ready(held.platform);
  const dir = await deps.sendChats();
  if (!dir.connected[held.platform]) throw new ToolError('not_sent', notSent(`${BOT_PLATFORM_NAMES[held.platform]} bot is not running. The user turns it on in Settings › Bot integrations.`));
  const chat = sendableChats(dir).find((one) => one.platform === held.platform && one.id === held.chatId);
  if (!chat) throw new ToolError('not_paired', notSent('The chat the user approved is no longer paired with the bot.'));
  const status = deps.botStatus(chat.platform);
  if (status !== null && status !== 'running') throw new ToolError('not_sent', notConnected(chat.platform));
  const text = str(args.message);
  const wrong = textProblem(chat.platform, text);
  if (wrong) throw new ToolError('invalid_arguments', wrong);
  signal.throwIfAborted();
  try {
    await deps.sendToChat(chat.platform, chat.id, text, signal);
  } catch (err: unknown) {
    const why = err instanceof Error ? err.message : String(err);
    if (wasPartlySent(err)) throw new AnswerLostError(`The first part of the text is in the chat, the rest may be missing: ${why}`);
    if (maybeThere(err, signal)) throw new AnswerLostError(why);
    throw new ToolError('not_sent', notSent(why));
  }
  return { sent: true, to: chatWord(dir, chat), platform: BOT_PLATFORM_NAMES[chat.platform] };
}
