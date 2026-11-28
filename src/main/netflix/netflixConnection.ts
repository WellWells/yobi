/**
 * Builds the live, in-process Netflix MCP connection: the title reader (a reading window of the
 * user's browser, on the profile folder the connector signed in to) behind an McpServer, linked to
 * an SDK Client over InMemoryTransport (no network, no port). Loaded lazily by the registry.
 */
import { readNetflixWords, searchNetflix } from '../flow/skills/netflixVideo';
import { cuesText, trackLabel, trackTag } from '../flow/skills/netflixParse';
import { netflixSearchUrl } from '../../shared/linkSites/netflixLinks';
import { matchVideoRef, netflixVideoRef } from '../../shared/linkSites/rows';
import { createNetflixMcpServer, type NetflixServiceLike, type NetflixTitleRead } from './netflixMcpServer';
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

const service: NetflixServiceLike = { read, search };

export async function connectNetflixMcp(clientName: string, clientVersion: string): Promise<InProcessConnection> {
  return connectInProcess(createNetflixMcpServer(service), clientName, clientVersion);
}
