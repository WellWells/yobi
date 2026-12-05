import type { messagingApi } from '@line/bot-sdk';
import type { LineClient } from './client';
import type { LinePostbackEvent } from './events';

export const LINE_POSTBACK_DATA_MAX = 300;

const PREFIX_PATTERN = /^[a-z][a-z0-9]{0,7}$/;

export type LinePostbackHandler = (event: LinePostbackEvent, payload: string) => Promise<void>;

export function linePostbackData(prefix: string, payload: string): string {
  if (!PREFIX_PATTERN.test(prefix)) throw new Error(`Invalid LINE postback prefix: ${prefix}`);
  const data = `${prefix}:${payload}`;
  if (data.length > LINE_POSTBACK_DATA_MAX) throw new Error(`LINE postback data over ${LINE_POSTBACK_DATA_MAX} characters`);
  return data;
}

export interface LinePostbackRouterDeps {
  onLog: (message: string) => void;
  isBlocked?: (userId: string) => boolean;
}

export class LinePostbackRouter {
  private readonly handlers = new Map<string, LinePostbackHandler>();

  constructor(private readonly deps: LinePostbackRouterDeps) {}

  register(prefix: string, handler: LinePostbackHandler): void {
    if (!PREFIX_PATTERN.test(prefix)) throw new Error(`Invalid LINE postback prefix: ${prefix}`);
    if (this.handlers.has(prefix)) throw new Error(`LINE postback prefix already registered: ${prefix}`);
    this.handlers.set(prefix, handler);
  }

  async dispatch(events: readonly LinePostbackEvent[]): Promise<void> {
    for (const event of events) {
      if (this.deps.isBlocked?.(event.userId)) {
        this.deps.onLog(`[line] postback from blocked user ${event.userId} — ignored`);
        continue;
      }
      const handled = this.route(event);
      if (!handled) continue;
      try {
        await handled.handler(event, handled.payload);
      } catch (err: unknown) {
        this.deps.onLog(`[line] postback "${handled.prefix}" failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  private route(event: LinePostbackEvent): { prefix: string; payload: string; handler: LinePostbackHandler } | null {
    const { data } = event;
    const colon = data.indexOf(':');
    const prefix = colon > 0 ? data.slice(0, colon) : '';
    const handler = prefix ? this.handlers.get(prefix) : undefined;
    if (!handler || data.length > LINE_POSTBACK_DATA_MAX) {
      this.deps.onLog(`[line] postback from ${event.userId} with unrecognised data (${data.length} chars) — ignored`);
      return null;
    }
    return { prefix, payload: data.slice(colon + 1), handler };
  }
}

export async function replyByToken(
  client: LineClient | null,
  replyToken: string | undefined,
  message: string | messagingApi.FlexMessage,
  onLog: (message: string) => void,
): Promise<boolean> {
  if (!client || !replyToken) {
    onLog(`[line] reply skipped — ${client ? 'no reply token' : 'client not ready'}`);
    return false;
  }
  try {
    if (typeof message === 'string') await client.replyText(replyToken, message);
    else await client.replyFlex(replyToken, message);
    return true;
  } catch (err: unknown) {
    onLog(`[line] reply failed: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}
