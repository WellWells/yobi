const DIRECT_CHAT_ID = /^u[0-9a-f]{32}$/u;

export function isLineDirectChat(chatId: string): boolean {
  return DIRECT_CHAT_ID.test(chatId);
}

export function isLineGroupChat(chatId: string): boolean {
  return chatId.startsWith('c');
}

export function isLineSelfChat(chatId: string): boolean {
  const own = chatId.slice(chatId.indexOf('/') + 1);
  return isLineGroupChat(own) || isLineDirectChat(own);
}
