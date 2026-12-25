import type { TelegramContext } from './commandHandlers';

export const TELEGRAM_CALLBACK_DATA_MAX = 64;

const PREFIX_PATTERN = /^[a-z][a-z0-9]{0,7}$/;

export type TelegramCallbackHandler = (ctx: TelegramContext, payload: string) => Promise<void>;

export function telegramCallbackData(prefix: string, payload: string): string {
  if (!PREFIX_PATTERN.test(prefix)) throw new Error(`Invalid Telegram callback prefix: ${prefix}`);
  const data = `${prefix}:${payload}`;
  if (Buffer.byteLength(data, 'utf8') > TELEGRAM_CALLBACK_DATA_MAX) {
    throw new Error(`Telegram callback data over ${TELEGRAM_CALLBACK_DATA_MAX} bytes`);
  }
  return data;
}

export async function answerPress(
  ctx: TelegramContext,
  onLog: (message: string) => void,
  answer?: { text: string; show_alert?: boolean },
): Promise<void> {
  try {
    await (answer ? ctx.answerCallbackQuery(answer) : ctx.answerCallbackQuery());
  } catch (err: unknown) {
    onLog(`[telegram] could not acknowledge a button press: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export class TelegramCallbackRouter {
  private readonly handlers = new Map<string, TelegramCallbackHandler>();

  constructor(private readonly onLog: (message: string) => void) {}

  register(prefix: string, handler: TelegramCallbackHandler): void {
    if (!PREFIX_PATTERN.test(prefix)) throw new Error(`Invalid Telegram callback prefix: ${prefix}`);
    if (this.handlers.has(prefix)) throw new Error(`Telegram callback prefix already registered: ${prefix}`);
    this.handlers.set(prefix, handler);
  }

  async dispatch(ctx: TelegramContext): Promise<void> {
    const data = ctx.callbackQuery?.data ?? '';
    const split = data.indexOf(':');
    const prefix = split > 0 ? data.slice(0, split) : '';
    const handler = this.handlers.get(prefix);
    if (!handler) {
      this.onLog(`[telegram] button press with unknown data "${data.slice(0, TELEGRAM_CALLBACK_DATA_MAX)}" — ignored`);
      await ctx.answerCallbackQuery().catch(() => undefined);
      return;
    }
    try {
      await handler(ctx, data.slice(split + 1));
    } catch (err: unknown) {
      this.onLog(`[telegram] button "${prefix}" failed: ${err instanceof Error ? err.message : String(err)}`);
      await ctx.answerCallbackQuery().catch(() => undefined);
    }
  }
}
