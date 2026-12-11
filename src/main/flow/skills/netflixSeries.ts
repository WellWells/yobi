import { PAGE_PROFILE } from '../../netflix/netflixPage';
import type { VideoRef } from '../../../shared/linkSites/types';
import { sendLog } from '../../helpers';
import { readCatalogue } from './netflixParse';
import type { NetflixCatalogue } from './netflixParse';
import { inNetflixPage, pageGate, titleMetadata, waitAsProfile } from './netflixVideo';

const NETFLIX_HOME = 'https://www.netflix.com/browse';

export function homeProbe(profileId: string): string {
  return `(() => {
  ${pageGate(profileId)}
  if (document.readyState === 'loading' || /(^|\\/)ProfilesGate(\\/|$)/i.test(location.pathname)) return null;
  var who = ${PAGE_PROFILE};
  if (!who) return null;
  return who.id === ${JSON.stringify(profileId)} ? 'ready' : 'otherProfile';
})()`;
}

export async function readNetflixCatalogue(ref: VideoRef, signal?: AbortSignal): Promise<NetflixCatalogue> {
  const catalogue = await inNetflixPage(NETFLIX_HOME, signal, 'flow.error.ytdlInfoUnreadable', 'title', async (page, profileId) => {
    await waitAsProfile(page, NETFLIX_HOME, homeProbe(profileId));
    const metadata = await titleMetadata(page, ref.id);
    const read = readCatalogue(metadata?.body);
    if (!read) throw new Error(`Netflix's details of ${ref.id} could not be read (HTTP ${String(metadata?.status ?? 0)})`);
    return read;
  });
  const episodes = catalogue.seasons.reduce((sum, season) => sum + season.episodes.length, 0);
  sendLog(`📺 [Netflix] ${ref.id}: ${catalogue.film ? 'a film' : `${catalogue.seasons.length} seasons, ${episodes} episodes`}`);
  return catalogue;
}
