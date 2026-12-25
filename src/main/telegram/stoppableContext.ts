import { Api } from 'grammy';
import type { TelegramMessagingContext } from './messaging';

export function stoppableContext(mctx: TelegramMessagingContext, signal: AbortSignal, onCut?: () => void): TelegramMessagingContext {
  return {
    ...mctx,
    signal,
    getBot: () => {
      const bot = mctx.getBot();
      if (!bot) return null;
      const api = new Api(bot.token, bot.api.options);
      api.config.use(...bot.api.config.installedTransformers());
      api.config.use(async (prev, method, payload, own) => {
        if (!/^(?:send|edit)/.test(method)) return prev(method, payload, own);
        try {
          signal.throwIfAborted();
          return await prev(method, payload, signal as typeof own);
        } catch (err: unknown) {
          if (signal.aborted) onCut?.();
          throw err;
        }
      });
      return { token: bot.token, api };
    },
  };
}
