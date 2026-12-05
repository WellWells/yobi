import { AGENT_ASK_TTL_MAX_MINUTES } from '../../shared/types';
import type { BotAgentMedia } from './types';

export const HELD_MEDIA_MAX_MS = (AGENT_ASK_TTL_MAX_MINUTES + 1) * 60_000;

export type HeldMedia = Pick<BotAgentMedia, 'dispose' | 'failureText'>;

interface Held {
  media: HeldMedia;
  timer: ReturnType<typeof setTimeout>;
}

export class HeldMediaStore {
  private readonly held = new Map<string, Held>();

  hold(chatId: string, userId: string, media: HeldMedia): void {
    const key = heldKey(chatId, userId);
    void this.release(chatId, userId);
    const timer = setTimeout(() => {
      void this.release(chatId, userId);
    }, HELD_MEDIA_MAX_MS);
    timer.unref?.();
    this.held.set(key, { media, timer });
  }

  take(chatId: string, userId: string): HeldMedia | null {
    const key = heldKey(chatId, userId);
    const entry = this.held.get(key);
    if (!entry) return null;
    clearTimeout(entry.timer);
    this.held.delete(key);
    return entry.media;
  }

  async release(chatId: string, userId: string): Promise<void> {
    await this.take(chatId, userId)?.dispose().catch(() => undefined);
  }
}

function heldKey(chatId: string, userId: string): string {
  return `${chatId}\n${userId}`;
}
