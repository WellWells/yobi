export const PC_ACCOUNT = 'pc';

export function lineSelfChatKey(account: string, chatId: string): string {
  return account === PC_ACCOUNT ? chatId : `${account}/${chatId}`;
}

export function parseLineSelfChatKey(key: string): { account: string; chatId: string } {
  const slash = key.indexOf('/');
  if (slash < 0) return { account: PC_ACCOUNT, chatId: key };
  return { account: key.slice(0, slash), chatId: key.slice(slash + 1) };
}
