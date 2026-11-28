/**
 * Rewrites line-cli's CLI wording in messages coming from the native core into Yobi's tool wording,
 * so the model is never told to run a command or pass a flag that does not exist here.
 */
import { TOOL_WORDS } from './lineNotes';

const TIMELINE_COMMANDS: Record<string, string> = {
  notes: TOOL_WORDS.notes,
  'notes add': TOOL_WORDS.notesAdd,
  'notes comment': TOOL_WORDS.notesComment,
  'notes delete': TOOL_WORDS.notesDelete,
  'notes download': TOOL_WORDS.notesDownload,
  albums: TOOL_WORDS.albums,
  'albums add': TOOL_WORDS.albumsAdd,
  'albums delete': TOOL_WORDS.albumsDelete,
  'albums download': TOOL_WORDS.albumsDownload,
};

// The flags of the notes and albums commands, as their tools' parameters.
const TIMELINE_FLAGS: Record<string, string> = {
  id: TOOL_WORDS.id,
  ids: TOOL_WORDS.ids,
  comment: TOOL_WORDS.comment,
  comments: TOOL_WORDS.comments,
  cursor: TOOL_WORDS.cursor,
  photo: TOOL_WORDS.photo,
  file: TOOL_WORDS.file,
  title: TOOL_WORDS.title,
  to: TOOL_WORDS.to,
  'message-file': TOOL_WORDS.message,
  'dry-run': TOOL_WORDS.dryRun,
  'allow-duplicate': TOOL_WORDS.allowDuplicate,
  limit: TOOL_WORDS.limit,
  since: TOOL_WORDS.since,
  until: TOOL_WORDS.until,
};

/**
 * adaptMessage for the notes and albums ops: `'line notes C --id P'` becomes
 * `line_get_notes with chat C and id P`, a command at the start (`albums add needs …`) its tool, and
 * their flags the parameters.
 */
export function adaptTimelineMessage(s: string): string {
  const out = s
    .replace(
      /'?\bline (notes|albums)(?: (add|comment|delete|download))? ([^\s'-][^\s']*)(?: --id ([^\s']+))?'?/g,
      (_m, noun: string, sub: string | undefined, chat: string, id: string | undefined) =>
        `${TIMELINE_COMMANDS[sub ? `${noun} ${sub}` : noun]} with chat ${chat}${id ? ` and id ${id}` : ''}`,
    )
    .replace(/^(notes|albums) (add|comment|delete|download)\b/, (m) => TIMELINE_COMMANDS[m])
    .replace(/--([a-z][a-z-]*[a-z])\b/g, (m, flag: string) => TIMELINE_FLAGS[flag] ?? m);
  return adaptMessage(out);
}

/** Converts line-cli CLI phrasing (`--reply-to`, `line read X`, `line <cmd>`) to Yobi tool names. */
export function adaptMessage(s: string): string {
  return s
    .replace(/--reply-to\b/g, 'reply_to')
    .replace(/--allow-duplicate\b/g, 'allow_duplicate')
    .replace(/\bline read (\S+)/g, 'line_get_history with chat_id $1')
    // Only command-like contexts (start of text, a backtick, "run/use/try/with line status"): never prose.
    .replace(
      /(^|`|\b(?:run|use|try|with) )line (history|unread|search|status|send|download|preview|members|stats)\b/g,
      (_m, pre: string, cmd: string) => `${pre}line_${cmd === 'history' ? 'get_history' : cmd === 'unread' ? 'get_unread' : cmd}`,
    );
}
