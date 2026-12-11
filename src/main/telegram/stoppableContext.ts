import { Api } from 'grammy';
import type { TelegramMessagingContext } from './messaging';

export function stoppableContext(mctx: TelegramMessagingContext, signal: AbortSignal): TelegramMessagingContext {
  return {
    ...mctx,
    signal,
    getBot: () => {
      const bot = mctx.getBot();
      if (!bot) return null;
      const api = new Api(bot.token, bot.api.options);
      api.config.use(...bot.api.config.installedTransformers());
      api.config.use((prev, method, payload, own) => (
        prev(method, payload, /^(?:send|edit)/.test(method) ? signal as typeof own : own)
      ));
      return { token: bot.token, api };
    },
  };
}
