import { placeCardChoices } from '../botChat/placeCard';
import type { PlaceCard } from '../../shared/types';
import { LINE_PUSH_MESSAGES_MAX, type LineClient } from './client';
import { lineMenuFits, lineMenuMessage } from './flowMenu';
import { formatLineText } from './format';
import { safePush } from './messaging';

type LogFn = (line: string) => void;

export async function pushPlaceCard(
  client: LineClient | null,
  to: string,
  card: PlaceCard,
  strings: Record<string, string>,
  onLog: LogFn,
): Promise<void> {
  const text = formatLineText(card.text);
  const buttons = placeCardChoices(card, strings);
  if (client && lineMenuFits(text, buttons)) {
    try {
      await client.pushFlex(to, lineMenuMessage({ text, buttons, altText: card.title, ...(card.cover ? { image: card.cover } : {}) }));
      return;
    } catch (err: unknown) {
      onLog(`[line] place card not sent: ${String(err)}`);
    }
  }
  await safePush(client, to, text, onLog);
}

export async function pushPlacePhotos(client: LineClient | null, to: string, urls: readonly string[], onLog: LogFn): Promise<number> {
  if (!client) return 0;
  let went = 0;
  for (let from = 0; from < urls.length; from += LINE_PUSH_MESSAGES_MAX) {
    const batch = urls.slice(from, from + LINE_PUSH_MESSAGES_MAX);
    try {
      await client.pushImages(to, batch);
      went += batch.length;
    } catch (err: unknown) {
      onLog(`[line] place photos not sent: ${String(err)}`);
    }
  }
  return went;
}
