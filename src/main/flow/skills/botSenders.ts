import type { FlowExecutorDeps } from '../types';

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
    sendLineMessage: guarded(live.sendLineMessage),
    sendLineImage: guarded(live.sendLineImage),
    sendLineVideo: guarded(live.sendLineVideo),
    sendLineCarousel: guarded(live.sendLineCarousel),
    sendLineMenu: guarded(live.sendLineMenu),
    sendSocketBot: guarded(live.sendSocketBot),
  };
}
