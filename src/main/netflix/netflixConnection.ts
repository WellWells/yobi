import { readNetflixCatalogue } from '../flow/skills/netflixSeries';
import { readNetflixWords, searchNetflix } from '../flow/skills/netflixVideo';
import { cuesText, trackLabel, trackTag } from '../flow/skills/netflixParse';
import { netflixSearchUrl, netflixWatchUrl } from '../../shared/linkSites/netflixLinks';
import { matchVideoRef, netflixVideoRef } from '../../shared/linkSites/rows';
import { createNetflixMcpServer, type NetflixSeriesRead, type NetflixServiceLike, type NetflixTitleRead } from './netflixMcpServer';
import { connectInProcess, type InProcessConnection } from '../mcp/inProcessServer';

async function read(url: string, language: string, signal?: AbortSignal): Promise<NetflixTitleRead> {
  const ref = netflixVideoRef(url);
  if (!ref) throw new Error(`Not a Netflix title URL: ${url}`);
  const { title, tracks, words } = await readNetflixWords(ref, language, signal);
  const text = words ? cuesText(words.cues) : '';
  return {
    title: title.title,
    durationS: title.durationS,
    link: ref.url,
    languages: tracks.map((track) => ({ tag: trackTag(track), name: trackLabel(track) })),
    subtitles: words && text ? { language: trackTag(words.track), text } : null,
  };
}

async function search(query: string, signal?: AbortSignal): Promise<Array<{ title: string; link: string }>> {
  const ref = matchVideoRef(netflixSearchUrl(query));
  if (!ref) throw new Error(`Not words Netflix can be searched for: ${query}`);
  return (await searchNetflix(ref, signal)).map(({ title, url }) => ({ title, link: url }));
}

async function series(url: string, signal?: AbortSignal): Promise<NetflixSeriesRead> {
  const ref = netflixVideoRef(url);
  if (!ref) throw new Error(`Not a Netflix title URL: ${url}`);
  const { id, name, synopsis, film, seasons } = await readNetflixCatalogue(ref, signal);
  return {
    name,
    synopsis,
    film,
    link: id ? netflixWatchUrl(id) : ref.url,
    seasons: seasons.map((season) => ({
      season: season.seq,
      name: season.title,
      year: season.year,
      episodes: season.episodes.map((episode) => ({
        place: `S${season.seq}E${episode.seq}`,
        title: episode.title,
        synopsis: episode.synopsis,
        minutes: Math.round(episode.durationS / 60),
        link: netflixWatchUrl(episode.id),
      })),
    })),
  };
}

const service: NetflixServiceLike = { read, search, series };

export async function connectNetflixMcp(clientName: string, clientVersion: string): Promise<InProcessConnection> {
  return connectInProcess(createNetflixMcpServer(service), clientName, clientVersion);
}
