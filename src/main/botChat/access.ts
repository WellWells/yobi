import { isBotCommandAdminOnly, isBotCommandAllowed } from '../../shared/botCommandAccess';
import type { BotCommandAccess } from '../../shared/botCommandAccess';
import type { BuiltinFlowRight } from '../../shared/builtinFlowRight';
import type { BotBuiltinCommandKey } from '../../shared/types';

export interface BotChatAccessDeps {
  logTag: string;
  onLog: (message: string) => void;
  isPairedUser: (userId: string) => boolean;
  canChat?: (chatId: string, userId: string) => Promise<boolean>;
  canUseBuiltin?: (key: BotBuiltinCommandKey, chatId: string, userId: string) => Promise<boolean>;
  canUseDownloader?: (chatId: string, userId: string) => Promise<boolean>;
  canAnalyze?: (chatId: string, userId: string) => Promise<boolean>;
  isFlowAdmin?: (chatId: string, userId: string) => Promise<boolean>;
}

export interface BotChatAccess {
  mayChat: (chatId: string, userId: string) => Promise<boolean>;
  mayUseBuiltin: (key: BotBuiltinCommandKey, chatId: string, userId: string) => Promise<boolean>;
  mayDownload: (chatId: string, userId: string) => Promise<boolean>;
  mayAnalyze: (chatId: string, userId: string) => Promise<boolean>;
  mayRunBuiltin: (right: BuiltinFlowRight, chatId: string, userId: string) => Promise<boolean>;
  isFlowAdmin: (chatId: string, userId: string) => Promise<boolean>;
  mayRunFlowCommand: (command: BotCommandAccess, chatId: string, userId: string) => Promise<boolean>;
}

export function createBotChatAccess(
  deps: BotChatAccessDeps,
  downloadFallback: (userId: string) => boolean = () => true,
): BotChatAccess {
  async function failClosed(userId: string, what: 'rights' | 'grants', ask: () => Promise<boolean>): Promise<boolean> {
    try {
      return await ask();
    } catch (err: unknown) {
      deps.onLog(`${deps.logTag} could not read the ${what} of ${userId}: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }

  const isFlowAdmin = async (chatId: string, userId: string): Promise<boolean> => {
    const check = deps.isFlowAdmin;
    if (!check) return false;
    return failClosed(userId, 'grants', () => check(chatId, userId));
  };

  const mayDownload = async (chatId: string, userId: string): Promise<boolean> => {
    const check = deps.canUseDownloader;
    if (!check) return downloadFallback(userId);
    return failClosed(userId, 'grants', () => check(chatId, userId));
  };
  const mayAnalyze = async (chatId: string, userId: string): Promise<boolean> => {
    const check = deps.canAnalyze;
    if (!check) return downloadFallback(userId);
    return failClosed(userId, 'grants', () => check(chatId, userId));
  };

  return {
    mayDownload,
    mayAnalyze,
    mayRunBuiltin: (right, chatId, userId) => (right === 'analyze' ? mayAnalyze(chatId, userId) : mayDownload(chatId, userId)),
    mayChat: async (chatId, userId) => {
      const check = deps.canChat;
      if (!check) return deps.isPairedUser(userId);
      return failClosed(userId, 'rights', () => check(chatId, userId));
    },
    mayUseBuiltin: async (key, chatId, userId) => {
      const check = deps.canUseBuiltin;
      if (!check) return true;
      return failClosed(userId, 'grants', () => check(key, chatId, userId));
    },
    isFlowAdmin,
    mayRunFlowCommand: async (command, chatId, userId) => {
      if (!isBotCommandAdminOnly(command)) return isBotCommandAllowed(command, userId);
      if (!deps.isFlowAdmin) return false;
      return isBotCommandAllowed(command, userId, { admin: await isFlowAdmin(chatId, userId) });
    },
  };
}
