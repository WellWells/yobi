import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { createToolServer, ToolError, ToolResultWithNotes, type ToolServer } from '../mcp/inProcessServer';
import { approvedFacts } from '../mcp/approvedFacts';
import { ALSO_NAMED } from '../mcp/schemaAliases';
import { changeGate, holdsTo, type ApprovedChange, type ApprovedSend } from './approvedSend';
import { isLineError } from './errors';
import type { ReactOptions } from './lineAction';
import { REACTION_NAMES } from './lineMessageParts';
import { argOf, boolArg, invalid, limitArg, stringArg } from './lineArgs';
import type { LineServiceLike } from './lineService';
import type { LineReader } from './reader';
import { routeTool, type LineAccountsLike } from './lineAccountRouter';
import { callLineAccountTool, LINE_ACCOUNT_TOOL_NAMES, LINE_ACCOUNT_TOOLS, type LineAccountToolHost } from './lineAccountTools';
import { replyToArgument } from './lineSendReply';
import { fieldsArg, fieldsParam, selectFields, selects } from './lineFields';
import { callLineDownload, callLinePreview, LINE_MEDIA_TOOLS } from './lineMediaTools';
import { FLAT_HITS_ARG, groupHitsByChat, shapeReadMessages, shapeUnreadChats } from './lineOutput';
import { callLineReadTool, LINE_READ_TOOL_DEFS } from './lineReadTools';
import { checkMaxThreads, readHistory, readUnreadChats, type OnlineDeps } from './lineReadTool';
import { parseLineRange } from './lineTimeRange';
import { LINE_TIMELINE_DOWNLOAD_TOOLS, LINE_TIMELINE_GET_TOOLS, LINE_TIMELINE_WRITE_TOOLS } from './lineTimelineToolDefs';
import { callLineCommandTool, communityMembers, searchNotes, senderNames } from './lineCommands';
import type { CommandHost } from './lineCommandHost';
import { LINE_COMMAND_READ_TOOLS, LINE_COMMAND_WRITE_TOOLS } from './lineCommandToolDefs';
import { callLinePollTool, LINE_POLL_TOOL_NAMES } from './linePolls';
import { LINE_POLL_TOOLS } from './linePollToolDefs';
import { callLineTimelineTool } from './lineTimelineTools';

export const SERVER_NAME = 'LINE';

const SINCE = "Range start: YYYY-MM-DD, YYYYMMDD, 'YYYY-MM-DD HH:MM', RFC3339, unix seconds or milliseconds; this computer's local time unless an offset is given. A sent_at can be passed back as it is.";
const UNTIL = 'Range end (same formats; a bare date includes that whole day)';
const OFFLINE = { type: 'boolean', description: "Only what this computer stores: never contact LINE's server (default false)" };
const IDS_READ = {
  type: 'boolean',
  description: 'Give every message its id and sender_id (by default ids only where another message replies to it, sender_id only where two senders share a name); needed for line_read_around, line_download or reply_to',
};

const STORAGE_TOOLS: Tool[] = [
  {
    name: 'line_locate_paths',
    description:
      'Detect the OS and return the LINE data directory, account hints, and file structure. Works on Windows and macOS.',
    annotations: { readOnlyHint: true },
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'line_inspect_storage',
    description:
      'Report the LINE data directory footprint: total/cache bytes and the .db/.edb files with sizes and last-modified times. Works on Windows and macOS.',
    annotations: { readOnlyHint: true },
    inputSchema: { type: 'object', properties: {} },
  },
];

const STATS_AT = LINE_READ_TOOL_DEFS.findIndex((tool) => tool.name === 'line_get_stats') + 1;

const ACCOUNT = {
  type: 'string',
  description: 'The LINE account: its number, pc, id, email, label or name from line_accounts (default: the accounts line_switch_account chose, every account at first). With several accounts signed in, a change (not a dry_run) gives it exactly as line_accounts names it',
};

function withAccount(tools: Tool[]): Tool[] {
  return tools.map((tool) => ({ ...tool, inputSchema: { ...tool.inputSchema, properties: { ...tool.inputSchema.properties, account: ACCOUNT } } }));
}

export const LINE_TOOLS: Tool[] = withAccount([
  ...LINE_READ_TOOL_DEFS.slice(0, STATS_AT),
  ...LINE_TIMELINE_GET_TOOLS,
  ...LINE_READ_TOOL_DEFS.slice(STATS_AT),
  ...LINE_COMMAND_READ_TOOLS,
  {
    name: 'line_get_history',
    description:
      "Read one LINE chat's messages, oldest first: the newest ones by default, or a since/until range. " +
      "Without since/until: the newest limit messages (default 200). With since: the first N from since on; with only until: the last N up to until (default 500 with a range). Page older with until = the first sent_at, newer with since = the last sent_at (the boundary second repeats, so dedupe by id, or without ids: true by sent_at, sender and content); if a full page shares one sent_at, raise limit instead. This always returns a window, never the whole chat, so absence of something here is not evidence it was never said — use line_search_messages to look across all of history and all chats. Messages the user sent themselves carry from_me: true. Notes before the JSON say which chat a name resolved to, when the limit was reached and what this computer does not store. " +
      "Open chats (m…) and threads (t…): LINE for PC never stores thread replies, and stores an open chat's messages only as far as it has synced, so this tool reads the rest from LINE's server (LINE must be running and signed in; an account signed in from Yobi reads with its own sign-in, first its open chat's newest messages; it only reads, nothing changes on LINE). A thread: its first message and every reply. An open chat: its messages, including the ones this computer lacks, with the replies of its threads active in the span merged in by sent_at. A reply has thread_id; the message that starts a thread has thread_id and thread_replies. limit counts the open chat's own messages, not replies. At most max_threads threads are read (default 20), most recently active first, about one second per call to LINE's server: read only what the user needs. LINE's server keeps thread replies for only about 5 months, so a thread can have fewer replies than thread_replies (a note says so): tell the user rather than retrying. If LINE's server cannot be reached, it still returns what this computer stores and a note says what is missing; offline: true never contacts LINE's server. Messages read from LINE's server are not stored on this computer (an account signed in from Yobi keeps them): line_search_messages and line_get_stats do not see them, and line_read_around cannot find their ids. Windows only.",
    inputSchema: {
      type: 'object',
      properties: {
        chat_id: {
          type: 'string',
          description: 'Chat id from line_list_chats, or a chat name (exact id, then exact name, case-insensitive name, then substring; it must pick one chat, otherwise CHAT_AMBIGUOUS lists candidates to pick from)',
          [ALSO_NAMED]: ['chat'],
        },
        since: { type: 'string', description: SINCE },
        until: { type: 'string', description: UNTIL },
        limit: { type: 'number', description: 'Max messages (default 200, 500 with since/until, max 5000)' },
        max_threads: { type: 'number', description: 'Open chats: how many threads to read replies of (default 20, max 100)' },
        offline: OFFLINE,
        ids: IDS_READ,
        fields: fieldsParam('line_get_history'),
      },
      required: ['chat_id'],
    },
  },
  {
    name: 'line_get_unread',
    description:
      "List LINE chats with unread messages and those messages, oldest first, without marking anything read. " +
      "Uses LINE's own read boundary and never sends a read receipt. boundary says where they start: first_unread (groups, 1:1): at LINE's first unread message; read_marker (open chats, or when the first unread message is not on this computer): after the user's last read message; unread_count: LINE's marker lags behind, so only the newest unread_count after it; not_stored: LINE's boundary message is not on this computer, so no messages; none: LINE stored no boundary, so the newest unread_count stored messages, which may already be read. System events (joins, leaves, unsent markers, notices) in the range are returned but neither counted nor charged to per_chat_limit. available_count: unread messages stored on this computer; missing_count: unread_count - available_count; fully_synced: boundary first_unread or read_marker, nothing missing, not stale and LINE running. stale: LINE knows of activity (last_activity_at) newer than the newest stored message (newest_stored_at): open the chat in LINE to sync. An open chat's unread messages LINE for PC has not synced are read from LINE's server (LINE must be running; offline: true skips it), and then count as available and the chat is not stale. muted: notifications off. Official accounts are skipped unless include_official, hidden chats unless include_hidden (then marked hidden). Takes no chat: for one chat use line_get_history. Windows only.",
    inputSchema: {
      type: 'object',
      properties: {
        limit_chats: { type: 'number', description: 'Max chats (default 50, max 5000)' },
        include_official: { type: 'boolean', description: 'Include official/bot accounts (default false)' },
        include_hidden: { type: 'boolean', description: 'Include chats hidden from LINE\'s chat list (default false)' },
        per_chat_limit: { type: 'number', description: 'Max unread messages per chat, events not counted (default 200, max 5000)' },
        offline: OFFLINE,
        ids: IDS_READ,
      },
    },
  },
  {
    name: 'line_send',
    description:
      'Send a LINE text or files AS THE USER to a one-to-one chat or group: dry_run first, then the real send (the app asks the user). '
      + 'Steps: (1) call with dry_run: true; (2) call again with the same to, message, file and reply_to, without dry_run: the app shows the user the recipient, the text and the files and asks before anything is sent, so never ask the user to approve it yourself. '
      + 'Prefer the chat_id for to; a name must match exactly one chat. An open chat (m…) or one of its threads (t…: the message then answers in that thread; a new thread cannot be started) works too: not encrypted, and everyone in the community sees it from the user\'s profile there (from is that member id). reply_to there needs message, and mention_all is refused. Stickers: line_send_sticker. '
      + "reply_to sends it as LINE's Reply, quoting a message someone sent in the same chat: an id from line_search_messages or line_read_around, or from line_get_history / line_get_unread with ids: true. "
      + 'mention tags members of the group or open chat with a word written in the text: write @Name in message, and pass a member id, a member\'s exact name, or <word>=<id> when the word differs from the name here; mention_all with @All in the text tags everyone. Each person gets a notification, so tag only who the user asked for. '
      + 'End-to-end encrypted (Letter Sealing). A chat without it, as many official accounts, gets text as LINE\'s apps send it there, not encrypted (e2ee_version 0, with a note); files cannot go there (E2EE_DISABLED). Text: at most 10000 characters; a leading BOM is removed, CRLF and CR become LF, trailing line breaks are trimmed; other control characters are refused. '
      + "Files: up to 50 in file, each at most 1 GB (1 GB a day in all), each its own message, after the text when message is given too. JPEG, PNG and GIF go as photos (kind image; a GIF that moves plays in the chat), H.264 MP4 as videos (kind video), other videos as files (a note says why; as_file sends them all as files); a JPEG goes without its location (gps_removed). as_voice sends each file as a voice message instead (kind audio), which plays in the chat: it must be AAC sound in an MP4 (.m4a) file; anything else (MP3, WAV, a video ...) is INVALID_ARGUMENT and nothing is sent, so convert it first. Only types LINE allows: an INVALID_ARGUMENT naming types such as .exe means put them in a ZIP file. LINE deletes a file from its server after 7 days (expires_at). A send that stops at a failed file still returns every file, with error and message at the top: files with status sent were delivered, never resend them; uncertain (SEND_UNCERTAIN) may have been delivered, so check line_get_history before sending it again; not_sent ones were not tried. "
      + 'sent:true means LINE accepted it, even with verified:false: never resend. SEND_UNCERTAIN: check line_get_history before any retry. DUPLICATE_SEND: the same text or file went to this chat within 10 minutes; pass allow_duplicate only if the user really wants it sent again. '
      + 'Send at a human pace, never in bulk: LINE can restrict accounts that use unofficial clients. If the error says Windows blocked the connection, tell the user (the firewall must allow the program it names); do not retry. Windows only.',
    inputSchema: {
      type: 'object',
      properties: {
        to: { type: 'string', description: 'Chat id (preferred) or exact name of a one-to-one chat, group, open chat or thread' },
        message: { type: 'string', description: 'The text to send (UTF-8, at most 10000 characters); with file, sent first. Needed unless file is given' },
        file: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional: paths of files on this computer to send, in order (up to 50; any file file_read may read, chat-media included)',
        },
        as_file: { type: 'boolean', description: 'Send photos and videos in file as files (default false)' },
        as_voice: { type: 'boolean', description: 'Send each file in file as a voice message: AAC sound in an MP4 (.m4a) file (default false)' },
        reply_to: {
          type: 'string',
          description: "Optional: id (digits) of a message in the same chat to reply to, quoting it as LINE's Reply does; from line_search_messages, line_read_around, or line_get_history / line_get_unread with ids: true",
        },
        mention: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional, groups and open chats, not with file: members to tag, each a member id, an exact name, or <word>=<id>; the text must contain @ and that word',
        },
        mention_all: { type: 'boolean', description: 'Optional, groups only, not with file: tag everyone; the text must contain @All' },
        dry_run: { type: 'boolean', description: 'Build and show the message without sending (default false); always do this first' },
        allow_duplicate: { type: 'boolean', description: 'Send even if the same text went to this chat in the last 10 minutes' },
        confirm: { type: 'string', description: "One line in the user's language naming the recipient and what is being sent, shown before a real send" },
      },
      required: ['to'],
    },
  },
  {
    name: 'line_react',
    description:
      'React to a LINE message AS THE USER, or remove your reaction: dry_run first, then the real call (the app asks the user). '
      + 'One-to-one chats, groups, open chats and their threads. '
      + 'Steps: (1) call with dry_run: true and check the message it shows; (2) call again with the same arguments, without dry_run. '
      + 'id comes from line_search_messages or line_read_around, or from line_get_history / line_get_unread with ids: true; it must be a stored message of that chat. Give reaction or remove, not both. '
      + 'sent:true means LINE accepted it, even with verified:false. SEND_UNCERTAIN: check line_get_history before any retry. Windows only.',
    inputSchema: {
      type: 'object',
      properties: {
        to: { type: 'string', description: 'Chat id (preferred) or exact name of the chat or thread' },
        id: { type: 'string', description: 'Id (digits) of the message, as a string' },
        reaction: { type: 'string', enum: Object.values(REACTION_NAMES), description: 'The reaction to add' },
        remove: { type: 'boolean', description: 'Remove your reaction instead (default false)' },
        dry_run: { type: 'boolean', description: 'Show the message without reacting (default false); always do this first' },
        confirm: { type: 'string', description: "One line in the user's language naming the message and the reaction, shown before the real call" },
      },
      required: ['to', 'id'],
    },
  },
  {
    name: 'line_unsend',
    description:
      'Take back one of the user\'s own LINE messages: dry_run first, then the real call (the app asks the user). '
      + 'One-to-one chats, groups, open chats and their threads. '
      + 'Steps: (1) call with dry_run: true and check the message it shows; (2) call again with the same arguments, without dry_run. '
      + 'id comes from line_search_messages or line_read_around, or from line_get_history / line_get_unread with ids: true; a message someone else sent is refused. How old a message may be is LINE\'s rule (about an hour, 24 hours in open chats): the error says so when it is too late. '
      + 'This cannot be undone. sent:true means LINE accepted it, even with verified:false. SEND_UNCERTAIN: check line_get_history before any retry. Windows only.',
    inputSchema: {
      type: 'object',
      properties: {
        to: { type: 'string', description: 'Chat id (preferred) or exact name of the chat or thread' },
        id: { type: 'string', description: 'Id (digits) of the message, as a string' },
        dry_run: { type: 'boolean', description: 'Show the message without unsending it (default false); always do this first' },
        confirm: { type: 'string', description: "One line in the user's language naming the message, shown before the real call" },
      },
      required: ['to', 'id'],
    },
  },
  ...LINE_COMMAND_WRITE_TOOLS,
  ...LINE_TIMELINE_WRITE_TOOLS,
  ...LINE_POLL_TOOLS,
  ...LINE_MEDIA_TOOLS,
  ...LINE_TIMELINE_DOWNLOAD_TOOLS,
  ...STORAGE_TOOLS,
]).concat(LINE_ACCOUNT_TOOLS);

export function withNotes(value: unknown, notes: readonly string[]): unknown {
  return notes.length > 0 ? new ToolResultWithNotes(value, notes) : value;
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value) throw new Error(`Missing required argument: ${field}`);
  return value;
}

function onlineDeps(service: LineServiceLike, signal?: AbortSignal): OnlineDeps {
  return {
    connect: service.connectSquare ? () => service.connectSquare!() : undefined,
    ...(service.commandHost ? { names: (chatId, ids) => senderNames(service.commandHost!(), chatId, ids) } : {}),
    ...(service.saveReplies ? { saveReplies: (replies, removed) => service.saveReplies!(replies, removed) } : {}),
    signal,
  };
}

async function fetchOpenChatFirst(service: LineServiceLike, reader: LineReader, chat: string, offline: boolean): Promise<{ reader: LineReader; notes: string[] }> {
  if (offline || !service.nativeLogin || !service.fetchOpenChat) return { reader, notes: [] };
  const resolved = reader.resolveChatInfo(chat, false);
  if (resolved.type !== 'open') return { reader, notes: [] };
  const notes = await service.fetchOpenChat(resolved.chat_id);
  return { reader: await service.getReader(), notes };
}

async function getHistory(service: LineServiceLike, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
  const fields = fieldsArg('line_get_history', args.fields);
  const chat = stringArg(argOf(args, 'chat_id', 'chat'));
  if (!chat.trim()) throw invalid('line_get_history requires a chat_id or name');
  const limit = limitArg(args.limit);
  const maxThreads = checkMaxThreads(args.max_threads);
  const offline = boolArg(args.offline, 'offline');
  const ids = boolArg(args.ids, 'ids');
  const { sinceTs, untilTs } = parseLineRange(stringArg(args.since), stringArg(args.until));
  const fetched = await fetchOpenChatFirst(service, await service.getReader(), chat, offline);
  const reader = fetched.reader;
  const stopped = [...((await service.stoppedNotes?.()) ?? []), ...fetched.notes];
  const out = await readHistory(
    reader,
    { chat, sinceSec: sinceTs, untilSec: untilTs, limit, offline, maxThreads, savedHistory: service.nativeLogin === true, namedBoundary: fields !== null },
    onlineDeps(service, signal),
  );
  const keep = { senderIds: selects(fields, 'sender_id'), messageIds: selects(fields, 'id') };
  return withNotes(selectFields(shapeReadMessages(out.value, ids, keep), fields), [...stopped, ...out.notes]);
}

async function getUnread(service: LineServiceLike, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
  if (argOf(args, 'chat_id', 'chat') !== undefined) {
    throw invalid('line_get_unread takes no chat or other argument; use line_get_history with chat_id <chat_id> for one chat, or pick it from the output by chat_id');
  }
  const limitChats = limitArg(args.limit_chats, 'limit_chats');
  const perChatLimit = limitArg(args.per_chat_limit, 'per_chat_limit');
  const includeOfficial = boolArg(args.include_official, 'include_official');
  const includeHidden = boolArg(args.include_hidden, 'include_hidden');
  const offline = boolArg(args.offline, 'offline');
  const ids = boolArg(args.ids, 'ids');
  const reader = await service.getReader();
  const stopped = (await service.stoppedNotes?.()) ?? [];
  const out = await readUnreadChats(
    reader,
    { limitChats, perChatLimit, includeOfficial, includeHidden, offline, lineStopped: stopped.length > 0, savedHistory: service.nativeLogin === true },
    onlineDeps(service, signal),
  );
  return withNotes(shapeUnreadChats(out.value, ids), [...stopped, ...out.notes]);
}

function fileArgs(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  const list = Array.isArray(value) ? value : [value];
  return list.map((entry) => {
    if (typeof entry !== 'string') throw invalid('file takes the paths of files on this computer, as strings');
    return entry;
  }).filter((entry) => entry !== '');
}

async function callLineSend(service: LineServiceLike, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
  const notes: string[] = [];
  const notify = (note: string): number => notes.push(note);
  const to = requireString(args.to, 'to');
  const files = fileArgs(args.file);
  const hasText = typeof args.message === 'string';
  if (!hasText && files.length === 0) throw invalid('line_send requires message or file');
  const asFile = boolArg(args.as_file, 'as_file');
  if (asFile && files.length === 0) throw invalid('as_file applies to file; give the files to send with file');
  const asVoice = boolArg(args.as_voice, 'as_voice');
  if (asVoice && files.length === 0) throw invalid('as_voice applies to file; give the recordings to send with file');
  if (asVoice && asFile) throw invalid('give only one of as_file and as_voice');
  const replyTo = replyToArgument(args.reply_to);
  const mention = listArgument(args.mention);
  const mentionAll = boolArg(args.mention_all, 'mention_all');
  if (mention.length > 0 || mentionAll) {
    if (files.length > 0) throw invalid('mention and mention_all apply to a text message; send the files in a separate call');
    if (mention.includes('')) throw invalid('mention needs a member id or exact name');
  }
  const dryRun = args.dry_run === true;
  const approved = dryRun ? undefined : approvedFacts<ApprovedSend>();
  const common = {
    to,
    dryRun,
    ...(signal ? { signal } : {}),
    ...(approved ? { authorize: holdsTo(approved) } : {}),
    allowDuplicate: args.allow_duplicate === true,
    ...(replyTo !== undefined ? { replyTo } : {}),
    notify,
  };
  if (files.length === 0) {
    return withNotes(await service.send({ ...common, text: args.message as string, mention, mentionAll }), notes);
  }
  if (!service.sendFiles) throw invalid('sending files is not available here');
  const text = hasText && args.message !== '' ? (args.message as string) : undefined;
  return withNotes(await service.sendFiles({ ...common, files, ...(text !== undefined ? { text } : {}), asFile, asVoice }), notes);
}

function listArgument(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  return (Array.isArray(value) ? value : [value]).map((entry) => (typeof entry === 'string' ? entry : ''));
}

function messageIdArgument(value: unknown): string {
  if (typeof value === 'string' && value !== '') return value;
  throw invalid('id needs a LINE message id (digits), as a string');
}

function lastLook(dryRun: boolean, signal: AbortSignal | undefined): Pick<ReactOptions, 'mayGo' | 'signal'> {
  return dryRun ? {} : { mayGo: changeGate(approvedFacts<ApprovedChange>(), signal), signal };
}

async function callLineReact(service: LineServiceLike, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
  if (!service.react) throw invalid('reacting is not available here');
  const reaction = typeof args.reaction === 'string' ? args.reaction : '';
  const remove = boolArg(args.remove, 'remove');
  if ((reaction === '') === !remove) throw invalid('line_react needs either reaction or remove');
  const dryRun = args.dry_run === true;
  return service.react({
    to: requireString(args.to, 'to'), id: messageIdArgument(args.id), ...(remove ? { remove } : { reaction }), dryRun, ...lastLook(dryRun, signal),
  });
}

async function callLineUnsend(service: LineServiceLike, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
  if (!service.unsend) throw invalid('unsending is not available here');
  const dryRun = args.dry_run === true;
  const notes: string[] = [];
  const plan = await service.unsend({ to: requireString(args.to, 'to'), id: messageIdArgument(args.id), dryRun, notify: (note) => notes.push(note), ...lastLook(dryRun, signal) });
  return withNotes(plan, notes);
}

function commandHost(service: LineServiceLike): CommandHost {
  if (!service.commandHost) throw invalid('this is not available here');
  return service.commandHost();
}

async function askLine(service: LineServiceLike, name: string, args: Record<string, unknown>): Promise<{ value: unknown; notes: string[] } | null> {
  if (name === 'line_get_notes') return stringArg(args.search).trim() ? searchNotes(commandHost(service), args) : null;
  if (name !== 'line_get_members' || !service.commandHost) return null;
  const chat = stringArg(argOf(args, 'chat', 'chat_id'));
  if (!chat.trim()) return null;
  const found = (await service.getReader()).resolveChatInfo(chat, false);
  if (found.type === 'open') return communityMembers(service.commandHost(), found, args);
  if (stringArg(args.query).trim()) throw invalid('query of line_get_members works in open chats only; read the whole list instead');
  return null;
}

async function dispatch(service: LineServiceLike, name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
  const asked = await askLine(service, name, args);
  if (asked) return withNotes(asked.value, asked.notes);
  const read = callLineReadTool(service, name, args);
  if (read) {
    const answer = await read;
    return withNotes(answer.value, answer.notes);
  }
  const mayGo = changeGate(approvedFacts<ApprovedChange>(), signal);
  const timeline = callLineTimelineTool(service, name, args, signal, mayGo);
  if (timeline) {
    const answer = await timeline;
    return withNotes(answer.value, answer.notes);
  }
  const command = callLineCommandTool(() => commandHost(service), name, args, mayGo);
  if (command) {
    const answer = await command;
    return withNotes(answer.value, answer.notes);
  }
  if (LINE_POLL_TOOL_NAMES.has(name)) {
    if (!service.pollHost) throw invalid('polls are not available here');
    const answer = await callLinePollTool(service.pollHost(), name, args, mayGo);
    return withNotes(answer.value, answer.notes);
  }
  switch (name) {
    case 'line_locate_paths':
      return service.locate();
    case 'line_inspect_storage':
      return service.inspect();
    case 'line_get_history':
      return getHistory(service, args, signal);
    case 'line_get_unread':
      return getUnread(service, args, signal);
    case 'line_send':
      return callLineSend(service, args, signal);
    case 'line_react':
      return callLineReact(service, args, signal);
    case 'line_unsend':
      return callLineUnsend(service, args, signal);
    case 'line_download': {
      const answer = await callLineDownload(service, args);
      return withNotes(answer.value, answer.notes);
    }
    case 'line_preview': {
      const answer = await callLinePreview(service, args);
      return withNotes(answer.value, answer.notes);
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

function lineToolError(err: unknown): Error {
  const message = err instanceof Error ? err.message : String(err);
  if (!isLineError(err)) return new ToolError('ERROR', message);
  const candidates = err.candidates ?? [];
  return new ToolError(err.code, message, candidates.length > 0 ? { candidates } : {});
}

function shownToModel(name: string, args: Record<string, unknown>, result: unknown): unknown {
  if (name !== 'line_search_messages' || args[FLAT_HITS_ARG] === true || fieldsArg(name, args.fields)) return result;
  const noted = result instanceof ToolResultWithNotes;
  const hits = noted ? result.value : result;
  if (!Array.isArray(hits)) return result;
  return withNotes(groupHitsByChat(hits as object[]), noted ? result.notes : []);
}

export function createLineMcpServer(accounts: LineAccountsLike & LineAccountToolHost): ToolServer {
  return createToolServer({
    name: SERVER_NAME,
    tools: LINE_TOOLS,
    dispatch: async (name, args, signal) => {
      try {
        if (LINE_ACCOUNT_TOOL_NAMES.has(name)) return await callLineAccountTool(accounts, name, args);
        return shownToModel(name, args, await routeTool(accounts, name, args, signal, dispatch));
      } catch (err) {
        throw lineToolError(err);
      }
    },
  });
}
