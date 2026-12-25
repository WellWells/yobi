import { TOOL_WORDS } from './lineNotes';

const TIMELINE_COMMANDS: Record<string, string> = {
  notes: TOOL_WORDS.notes,
  'notes add': TOOL_WORDS.notesAdd,
  'notes comment': TOOL_WORDS.notesComment,
  'notes edit': TOOL_WORDS.notesEdit,
  'notes delete': TOOL_WORDS.notesDelete,
  'notes download': TOOL_WORDS.notesDownload,
  albums: TOOL_WORDS.albums,
  'albums add': TOOL_WORDS.albumsAdd,
  'albums delete': TOOL_WORDS.albumsDelete,
  'albums download': TOOL_WORDS.albumsDownload,
  polls: TOOL_WORDS.polls,
  'polls add': TOOL_WORDS.pollsAdd,
  'polls vote': TOOL_WORDS.pollsVote,
  'polls add-choice': TOOL_WORDS.pollsChange,
  'polls edit': TOOL_WORDS.pollsChange,
  'polls share': TOOL_WORDS.pollsChange,
  'polls close': TOOL_WORDS.pollsChange,
  'polls delete': TOOL_WORDS.pollsDelete,
};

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
  choice: TOOL_WORDS.choices,
  image: TOOL_WORDS.images,
  date: TOOL_WORDS.date,
  multiple: TOOL_WORDS.multiple,
  anonymous: TOOL_WORDS.anonymous,
  'allow-add': TOOL_WORDS.allowAdd,
  deadline: TOOL_WORDS.deadline,
  sticker: 'sticker',
  member: 'members',
  name: 'name',
  query: 'query',
  search: 'search',
  message: TOOL_WORDS.message,
};

export function adaptTimelineMessage(s: string): string {
  const out = s
    .replace(
      /'?\bline (notes|albums|polls)(?: (add-choice|add|comment|delete|download|vote|edit|share|close))? ([^\s'-][^\s']*)(?: --id ([^\s']+))?'?/g,
      (m: string, noun: string, sub: string | undefined, chat: string, id: string | undefined) => {
        const tool = TIMELINE_COMMANDS[sub ? `${noun} ${sub}` : noun];
        return tool ? `${tool} with chat ${chat}${id ? ` and id ${id}` : ''}` : m;
      },
    )
    .replace(
      /(change it with )?'?\bline (notes|albums|polls)( --id)?'?(?![\w-])/g,
      (_m: string, change: string | undefined, noun: string, id: string | undefined) => {
        const tool = change && noun === 'polls' ? TOOL_WORDS.pollsChange : TIMELINE_COMMANDS[noun];
        return `${change ?? ''}${tool}${id ? ' with id' : ''}`;
      },
    )
    .replace(/\bline-cli\b/g, 'Yobi')
    .replace(/^(notes|albums|polls) (add-choice|add|comment|delete|download|vote|edit|share|close)\b/, (m) => TIMELINE_COMMANDS[m] ?? m)
    .replace(/--([a-z][a-z-]*[a-z])\b/g, (m, flag: string) => TIMELINE_FLAGS[flag] ?? m);
  return adaptMessage(out);
}

const COMMAND_TOOLS: Record<string, string> = {
  contacts: 'line_get_contacts',
  chats: 'line_list_chats',
  members: 'line_get_members',
  stickers: TOOL_WORDS.stickers,
  announcements: TOOL_WORDS.announcements,
  accounts: 'line_accounts',
  read: TOOL_WORDS.read,
};

export function adaptCommandMessage(s: string): string {
  return adaptTimelineMessage(s
    .replace(/'?\bline members ([^\s']+)(?: --query ([^\s']+))?'?/g, (_m, chat: string, query: string | undefined) => `line_get_members with chat ${chat}${query ? ` and query ${query}` : ''}`)
    .replace(/'?\bline send --sticker\b'?/g, TOOL_WORDS.sticker)
    .replace(/'?\bline (contacts|chats|stickers|announcements|accounts)\b'?/g, (_m, noun: string) => COMMAND_TOOLS[noun])
    .replace(/\bline read\b(?! \S*[cumt][0-9a-f])/g, TOOL_WORDS.read));
}

export function adaptMessage(s: string): string {
  return s
    .replace(/--reply-to\b/g, 'reply_to')
    .replace(/--allow-duplicate\b/g, 'allow_duplicate')
    .replace(/--mention-all\b/g, 'mention_all')
    .replace(/--mention\b/g, 'mention')
    .replace(/\bline read (\S+)/g, 'line_get_history with chat_id $1')
    .replace(/'line login' signs it in again/g, 'the user signs it in again from the LINE connector in Settings')
    .replace(/line-cli sends files only with it/g, 'Yobi sends files only with it')
    .replace(/'line sync'/g, 'line_sync')
    .replace(
      /(^|`|\b(?:run|use|try|with) )line (history|unread|search|status|send|download|preview|members|stats|sync)\b/g,
      (_m, pre: string, cmd: string) => `${pre}line_${cmd === 'history' ? 'get_history' : cmd === 'unread' ? 'get_unread' : cmd}`,
    );
}
