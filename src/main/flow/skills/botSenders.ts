import { sendLog } from '../../helpers';
import type { FlowExecutorDeps } from '../types';
import { isPartlyDelivered, markPartlyDelivered } from '../userError';

export function sendersUntil(deps: FlowExecutorDeps, signal: AbortSignal | undefined): FlowExecutorDeps {
  if (!signal) return deps;
  const live = { ...deps, ...deps.telegramSendersUntil?.(signal) };
  const guarded = <A extends unknown[]>(send: ((...args: A) => Promise<void>) | undefined) => (
    send && (async (...args: A): Promise<void> => {
      signal.throwIfAborted();
      await send(...args);
    })
  );
  return {
    ...live,
    sendTelegramMessage: guarded(live.sendTelegramMessage),
    sendTelegramFile: guarded(live.sendTelegramFile),
    editTelegramVideo: guarded(live.editTelegramVideo),
    editTelegramText: guarded(live.editTelegramText),
    sendTelegramAlbum: guarded(live.sendTelegramAlbum),
    sendImageRelay: guarded(live.sendImageRelay),
    sendLineMessage: guarded(live.sendLineMessage),
    sendLineImage: guarded(live.sendLineImage),
    sendLineVideo: guarded(live.sendLineVideo),
    sendLineCarousel: guarded(live.sendLineCarousel),
    sendLineMenu: guarded(live.sendLineMenu),
    sendSocketBot: guarded(live.sendSocketBot),
  };
}

export async function sendToEach<T>(
  recipients: readonly T[],
  send: (recipient: T) => Promise<void>,
  { signal, onMaybeDelivered, endsAll = () => false }: {
    signal?: AbortSignal;
    onMaybeDelivered?: (maybe: boolean) => void;
    endsAll?: (err: unknown) => boolean;
  } = {},
): Promise<void> {
  let delivered = false;
  let failure: unknown;
  for (const recipient of recipients) {
    signal?.throwIfAborted();
    onMaybeDelivered?.(true);
    try {
      await send(recipient);
      delivered = true;
    } catch (err: unknown) {
      signal?.throwIfAborted();
      if (recipients.length > 1) sendLog(`⚠️ [Bot] One recipient did not get it: ${err instanceof Error ? err.message : String(err)}`);
      delivered ||= isPartlyDelivered(err);
      onMaybeDelivered?.(delivered);
      failure ??= err;
      if (!delivered && endsAll(err)) break;
    }
  }
  if (failure === undefined) return;
  throw delivered && failure instanceof Error ? markPartlyDelivered(failure) : failure;
}
