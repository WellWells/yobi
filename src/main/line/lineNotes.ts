export const TOOL_WORDS = {
  since: 'since',
  until: 'until',
  limit: 'limit',
  maxThreads: 'max_threads',
  offline: 'offline: true',
  limitChats: 'limit_chats',
  perChatLimit: 'per_chat_limit',
  ids: 'ids: true',
  read: 'line_get_history',
  around: 'line_read_around',
  search: 'line_search_messages',
  stats: 'line_get_stats',
  self: 'this tool',
  notes: 'line_get_notes',
  notesAdd: 'line_add_note',
  notesComment: 'line_comment_note',
  notesEdit: 'line_edit_note',
  notesDelete: 'line_delete_note',
  notesDownload: 'line_download_note_media',
  albums: 'line_get_albums',
  albumsAdd: 'line_add_album_photos',
  albumsDelete: 'line_delete_album',
  albumsDownload: 'line_download_album',
  polls: 'line_get_polls',
  pollsAdd: 'line_add_poll',
  pollsVote: 'line_vote_poll',
  pollsChange: 'line_change_poll',
  pollsDelete: 'line_delete_poll',
  forward: 'line_forward',
  sticker: 'line_send_sticker',
  stickers: 'line_get_stickers',
  markRead: 'line_mark_read',
  announcements: 'line_get_announcements',
  announcementChange: 'line_change_announcement',
  groupCreate: 'line_create_group',
  groupChange: 'line_change_group',
  friendChange: 'line_change_friend',
  noteShare: 'line_share_note',
  choices: 'choices',
  images: 'images',
  date: 'date',
  multiple: 'multiple',
  anonymous: 'anonymous',
  allowAdd: 'allow_add',
  deadline: 'deadline',
  id: 'id',
  comment: 'comment',
  comments: 'comments',
  cursor: 'cursor',
  photo: 'photo',
  file: 'file',
  title: 'title',
  to: 'to',
  message: 'message',
  dryRun: 'dry_run: true',
  allowDuplicate: 'allow_duplicate',
} as const;

export function readCall(chatId: string): string {
  return `${TOOL_WORDS.read} with chat_id ${chatId}`;
}

export function resolvedNote(arg: string, chat: { chat_id: string; type: string; name: string }): string {
  const a = arg.trim();
  return a === chat.chat_id ? '' : `note: resolved "${a}" -> ${chat.chat_id} (${chat.type}, ${chat.name})`;
}

export function limitNote(n: number, limit: number, next: string): string {
  return n >= limit ? `note: returned ${n} = limit ${limit}, more may exist; ${next}` : '';
}

export function isLimitNote(note: string): boolean {
  return /^note: returned \d+ = limit \d+, /.test(note);
}

export function nextPage(order: 'asc' | 'desc'): string {
  return order === 'asc' ? 'newer: rerun with since <last sent_at>' : 'older: rerun with until <last sent_at>';
}

const BOUNDARY_REPEATS = ` (items in the boundary second repeat; dedupe by id, or for ${TOOL_WORDS.read} without ${TOOL_WORDS.ids} by sent_at, sender and content)`;

export function pageNote(n: number, limit: number, first: string, last: string, next: string, named = false): string {
  if (n >= limit && first !== '' && first === last) {
    return `note: returned ${n} = limit ${limit}, all sent at ${first}; paging by sent_at cannot pass this second, rerun with a larger ${TOOL_WORDS.limit}`;
  }
  const hint = named ? next.replaceAll('<first sent_at>', first || '<first sent_at>').replaceAll('<last sent_at>', last || '<last sent_at>') : next;
  return limitNote(n, limit, hint + BOUNDARY_REPEATS);
}
