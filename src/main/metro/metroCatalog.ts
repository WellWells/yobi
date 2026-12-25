import { KRTC_KLRT_TRANSFERS } from './krtcStations';
import { klrtSource, krtcSource, krtcStatus } from './krtcSource';
import type { MetroCatalog } from './metroService';
import { METRO_ALIASES, METRO_STATIONS } from './metroNames';
import { NORTH_TRANSFERS } from './metroNetworks';
import type { TransferLink } from './metroNetworks';
import { fetchNoticeExcerpt, fetchNotices } from './metroNotices';
import { ankengSource, danhaiSource, sanyingSource } from './ntmetroSource';
import { ntmetroStatus } from './ntmetroStatus';
import { tmrtSource, tmrtStatus } from './tmrtSource';
import { trtcWithCircular } from './trtcCircular';
import { trtcStatus } from './trtcSource';
import { tymcSource, tymcStatus } from './tymcSource';

export { METRO_ALIASES };

const KAOHSIUNG_TRANSFERS: readonly TransferLink[] = KRTC_KLRT_TRANSFERS.map(({ krtc, klrt }) => ({
  a: { network: 'krtc', code: krtc },
  b: { network: 'klrt', code: klrt },
  cardDiscount: false,
}));

export const METRO_CATALOG: MetroCatalog = {
  stations: METRO_STATIONS,
  aliases: METRO_ALIASES,
  sources: {
    trtc: trtcWithCircular,
    tymc: tymcSource,
    danhai: danhaiSource,
    ankeng: ankengSource,
    sanying: sanyingSource,
    tmrt: tmrtSource,
    krtc: krtcSource,
    klrt: klrtSource,
  },
  statusSources: [trtcStatus, tymcStatus, ntmetroStatus, tmrtStatus, krtcStatus],
  transfers: [...NORTH_TRANSFERS, ...KAOHSIUNG_TRANSFERS],
  notices: fetchNotices,
  noticeExcerpt: fetchNoticeExcerpt,
};
