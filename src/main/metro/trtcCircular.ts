import { CIRCULAR_BOARD_PAGE, circularDepartures } from './ntmetroLive';
import { trtcSource } from './trtcSource';
import { onCircular } from './trtcStations';
import type { NetworkSource } from './metroTypes';

export const trtcWithCircular: NetworkSource = {
  ...trtcSource,
  async quote(from, to, when, deps) {
    const quote = await trtcSource.quote(from, to, when, deps);
    if (!when.isNow || !onCircular(from) || !onCircular(to)) return quote;
    try {
      const board = await circularDepartures(from, to, deps);
      return board.length > 0
        ? { ...quote, departures: board, sources: [...quote.sources, CIRCULAR_BOARD_PAGE] }
        : quote;
    } catch {
      return quote;
    }
  },
};
