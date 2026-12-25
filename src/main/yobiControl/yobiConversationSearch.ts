import * as path from 'node:path';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { isFailedTurn } from '../../shared/conversationDoc';
import type { ConversationHeadingAliases, ConversationTurn } from '../../shared/conversationDoc';
import { nearestConversations, searchConversations, searchWords } from '../../shared/conversationSearch';
import type { StoredConversation } from '../../shared/conversationSearch';
import { normalizeTitle } from '../../shared/conversationTitle';
import { holdsTerm, searchForm } from '../../shared/kbTokens';
import { clipLine, wholeCharsWithin } from '../../shared/textBudget';
import type { OutputFile } from '../../shared/types';
import { compareOutputFilesByTime, readOutputFile } from '../files';
import { ToolError } from '../mcp/inProcessServer';
import type { McpCallAccess } from '../mcp/mcpTypes';
import { ALSO_NAMED } from '../mcp/schemaAliases';
import { localTime } from './localTime';

export interface YobiConversationSearchDeps {
  conversationFiles: () => Promise<{ files: Array<{ path: string; content: string }>; withheld: number; unreadable: number }>;
  headingAliases: () => Promise<ConversationHeadingAliases>;
}

export const YOBI_CONVERSATION_SEARCH_TOOLS: Tool[] = [
  {
    name: 'yobi_search_conversations',
    description: 'Search the user\'s past conversations with Yobi for what was said or decided ("last time", 上次, 之前聊過, 我們那時候決定). Use it whenever the user points at something from an earlier conversation, instead of asking them to say it again. query = the few words that name the subject, never the whole question; when nothing fits, try other words before saying it was not found. In the answer, name the conversation by its title and date.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'The few words that name the subject ("dehumidifier compare"), not the whole question',
          [ALSO_NAMED]: ['q', 'search', 'keywords', 'keyword', 'words', 'text', 'topic', 'subject', 'question'],
        },
      },
      required: ['query'],
    },
    annotations: { title: 'Search past conversations', readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
  },
];

export const CURRENT_CONVERSATION_ARG = '__yobi_current_conversation';

const OWNER_ONLY = 'Nothing was read. Past conversations are searched only for Yobi\'s owner, in Yobi itself or in the owner\'s own private chat with a bot. Do not call this again here: say so in the answer. A subagent cannot search them either: report that, and the agent that started you will.';

export function prepareConversationSearch(args: Record<string, unknown>, access: McpCallAccess = {}): { args: Record<string, unknown> } | { denied: string } {
  const { [CURRENT_CONVERSATION_ARG]: _fromModel, ...asked } = args;
  if (!access.ownConversations) return { denied: OWNER_ONLY };
  const { current } = access.ownConversations;
  return { args: current ? { ...asked, [CURRENT_CONVERSATION_ARG]: current } : asked };
}

const RESULT_MAX = 12_000;
const SHOWN_MAX = 5;
const BEST_WEIGHT = 3;
const TITLE_MAX = 120;

interface Past {
  file: OutputFile;
  title: string;
  turns: Array<{ user: string; assistant: string }>;
}

function mayBeShown(turn: ConversationTurn): boolean {
  return turn.meta.sh === undefined && !isFailedTurn(turn);
}

function beforeBrokenMarker(text: string): string {
  return text.replace(/^[ \t]*<!--[ \t]*yobi:[^]*/m, '').trim();
}

function repeatsHiddenTurn(title: string, turns: readonly ConversationTurn[]): boolean {
  const repeated = turns.filter(({ prompt }) => normalizeTitle(prompt).startsWith(title.replace(/…$/, '')));
  return repeated.length > 0 && !repeated.some(mayBeShown);
}

function pastConversation(filePath: string, content: string, headings: ConversationHeadingAliases): StoredConversation<Past> {
  return {
    raw: `${path.basename(filePath)}\n${content}`,
    read: () => {
      const { file, doc } = readOutputFile(filePath, content, headings);
      const all = doc?.turns ?? [];
      const turns = all.filter(mayBeShown)
        .map(({ prompt, response }) => ({ user: beforeBrokenMarker(prompt), assistant: beforeBrokenMarker(response) }));
      const isTitled = doc?.title === file.preview && !repeatsHiddenTurn(file.preview, all);
      const title = isTitled ? file.preview : path.basename(filePath, '.md');
      const said = turns.map(({ user, assistant }) => `${user}\n${assistant}`);
      return { item: { file, title, turns }, title, turns: said, text: said.length > 0 ? [title, ...said].join('\n') : '' };
    },
  };
}

export async function conversationTitles(deps: YobiConversationSearchDeps): Promise<ReadonlyMap<string, string>> {
  const [{ files }, headings] = await Promise.all([deps.conversationFiles(), deps.headingAliases()]);
  return new Map(files.map((file) => [file.path, pastConversation(file.path, file.content, headings).read().item.title]));
}

const newestFirst = (a: Past, b: Past): number => compareOutputFilesByTime(a.file, b.file);

function nameOf({ file, title }: Past): { title: string; date?: string } {
  return { title: clipLine(title, TITLE_MAX), ...(file.timestamp ? { date: localTime(new Date(file.timestamp)) } : {}) };
}

export async function searchPastConversations(deps: YobiConversationSearchDeps, args: Record<string, unknown>): Promise<unknown> {
  const query = typeof args.query === 'string' ? args.query.replace(/\s+/g, ' ').trim() : '';
  if (!query) throw new ToolError('invalid_arguments', 'query must hold the words that name the subject.');
  const { files, withheld, unreadable } = await deps.conversationFiles();
  if (files.length === 0 && unreadable > 0) {
    throw new ToolError('unreadable', 'Nothing was read: the files of the saved conversations could not be opened just now. Say that, not that nothing was found.');
  }
  if (files.length === 0 && withheld > 0) {
    throw new ToolError('not_allowed', 'Nothing was read: the user\'s Agent permissions do not include the folder Yobi keeps conversations in.');
  }
  const headings = await deps.headingAliases();
  const current = args[CURRENT_CONVERSATION_ARG];
  const all = files
    .filter((file) => typeof current !== 'string' || path.relative(current, file.path) !== '')
    .map((file) => pastConversation(file.path, file.content, headings));
  const unread = [
    withheld > 0 ? ` ${withheld} more were not searched: the user's Agent permissions close their folder.` : '',
    unreadable > 0 ? ` ${unreadable} more could not be read just now, and may hold it.` : '',
  ].join('');

  const found = searchConversations(query, all, newestFirst);
  if (found.length === 0) {
    const closest = nearestConversations(query, all, newestFirst).slice(0, SHOWN_MAX).map(({ item }) => nameOf(item));
    return {
      matching: 0,
      conversations: [],
      ...(closest.length > 0 ? { closest } : {}),
      note: `${closest.length > 0
        ? 'No conversation has enough of these words in one turn; closest only shares some and may be about something else. Search again with just the one or two words that name the subject, then with other words for it, before saying it was not found.'
        : 'No conversation has any of these words. Search again with other words for the subject before saying it was not found.'}${unread}`,
    };
  }

  const phrase = searchForm(query);
  const words = searchWords(query);
  const heldIn = (part: string): Held => {
    const whole = part.indexOf(phrase);
    if (whole >= 0) return { much: words.length + 1, at: whole };
    const held = words.filter((word) => holdsTerm(part, word)).map((word) => part.indexOf(word));
    return { much: held.length, at: Math.min(...held) };
  };
  const shown = found.slice(0, SHOWN_MAX).map(({ item, turn }) => ({
    item, at: [...new Set([turn, turn + 1, item.turns.length - 1])].filter((index) => index < item.turns.length),
  }));
  const note = `In the answer, say which conversation it was (title and date). "…" marks text left out; other words show other parts.${
    found.length > shown.length ? ` These are the best ${shown.length} of ${found.length}: more of the subject's own words narrow them down.` : ''}${unread}`;
  const within = (room: number): unknown => {
    const rooms = shareRoom(shown.map(({ item, at }) => at.reduce((sum, index) => sum + item.turns[index].user.length + item.turns[index].assistant.length, 0)), room, BEST_WEIGHT);
    return {
      matching: found.length,
      conversations: shown.map(({ item, at }, i) => ({ ...nameOf(item), turns: item.turns.length, excerpts: excerptsOf(item, at, heldIn, rooms[i]) })),
      note,
    };
  };
  let room = RESULT_MAX;
  while (room > 0 && JSON.stringify(within(room)).length >= RESULT_MAX) room = Math.floor(room * 0.85);
  return within(room);
}

interface Held { much: number; at: number }

function excerptsOf({ turns }: Past, at: readonly number[], heldIn: (part: string) => Held, room: number): Array<{ turn: number; user: string; assistant: string }> {
  const texts = at.flatMap((index) => [turns[index].user, turns[index].assistant]);
  const rooms = shareRoom(texts.map((text) => text.length), room);
  const cut = texts.map((text, i) => passageAbout(text, heldIn, rooms[i]));
  return at.map((index, i) => ({ turn: index + 1, user: cut[2 * i], assistant: cut[2 * i + 1] }));
}

function shareRoom(needs: readonly number[], room: number, firstWeight = 1): number[] {
  const weights = needs.map((_, i) => (i === 0 ? firstWeight : 1));
  const rooms = needs.map(() => 0);
  let left = room;
  let parts = weights.reduce((sum, weight) => sum + weight, 0);
  for (const i of needs.map((_, i) => i).sort((a, b) => needs[a] / weights[a] - needs[b] / weights[b])) {
    rooms[i] = Math.min(needs[i], Math.floor((left * weights[i]) / parts));
    left -= rooms[i];
    parts -= weights[i];
  }
  return rooms;
}

function passageAbout(text: string, heldIn: (part: string) => Held, max: number): string {
  if (text.length <= max) return text;
  const size = Math.max(0, max - 2);
  const step = Math.max(1, Math.floor(size / 4));
  const form = searchForm(text);
  let start = 0;
  let most = 0;
  for (let from = 0; from < text.length; from += step) {
    const { much, at } = heldIn(form.slice(from, from + size));
    if (much <= most) continue;
    most = much;
    start = Math.max(from, from + at - step);
  }
  if (/^[\uDC00-\uDFFF]/.test(text.slice(start, start + 1))) start += 1;
  const passage = wholeCharsWithin(text.slice(start), size);
  return `${start > 0 ? '…' : ''}${passage}${start + passage.length < text.length ? '…' : ''}`;
}
