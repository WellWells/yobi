import type { SkillType } from '../../../shared/types';
import { parseJsonStringArray, splitUrlListText } from '../../../shared/urlRows';

const PRIVATE_TOOLS = new Set<string>(['file_read', 'file_list', 'clipboard', 'sysinfo', 'shell', 'kb_search', 'run_flow'] satisfies (SkillType | 'kb_search' | 'run_flow')[]);

const WRITTEN_TOOLS = new Set<string>([
  'llm', 'research', 'delegate', 'kb_search', 'agoda_reviews', 'draw_image',
  'assess_flow', 'build_flow', 'edit_flow',
]);

export interface RuledCall {
  tool: string;
  config: Readonly<Record<string, string>>;
  server?: { privateData: boolean; anyAddress: boolean } | null;
}

export interface AddressRule {
  seen(text: string | undefined): void;
  readPrivate(): void;
  refused(call: RuledCall): string | null;
  settled(call: RuledCall, observation: string): void;
}

export function readsPrivate(call: RuledCall): boolean {
  if (PRIVATE_TOOLS.has(call.tool)) return true;
  return call.server !== undefined && call.server?.privateData !== false;
}

interface Address {
  host: string;
  rest: string;
}

function decoded(text: string): string {
  return text.replace(/(?:%[0-9a-f]{2})+/gi, (run) => {
    try { return decodeURIComponent(run); } catch { return run; }
  });
}

function parsed(raw: string): Address | null {
  const text = raw.trim();
  let url: URL;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) || /^https?:/i.test(text) ? text : `https://${text}`); } catch { return null; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  const login = url.username || url.password ? `${url.username}:${url.password}@` : '';
  return {
    host: `${login}${url.host.replace(/^www\./, '')}`,
    rest: decoded(url.pathname + url.search + url.hash).replace(/\/+$/, ''),
  };
}

const TEXT_END = String.raw`\s"<>\\|，。、；：！？「」『』（）【】《》`;
const WITH_SCHEME = new RegExp(String.raw`https?:\/\/(?:\[[0-9a-f:.]+\]|[\p{L}\p{N}._~@:-]+)(?:[/?#][^${TEXT_END}]*)?`, 'giu');
const WITHOUT_SCHEME = new RegExp(String.raw`(?<![a-z0-9.@_\/-])(?:(?:[a-z0-9-]{1,63}\.){1,8}[a-z]{2,24}|\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?(?:[/?#][^${TEXT_END}]*)?`, 'giu');

function addressesIn(text: string): Address[] {
  const plain = text.replace(/\\\//g, '/').replace(/\\u0026|&amp;/gi, '&');
  return [...plain.match(WITH_SCHEME) ?? [], ...plain.match(WITHOUT_SCHEME) ?? []]
    .map((found) => parsed(found.replace(/^(https?:\/\/[^/?#]*?\.[a-z]{2,24})[^\x00-\x7f/?#][^/?#]*/i, '$1')))
    .filter((address): address is Address => address !== null);
}

function covers(given: Address, asked: Address): boolean {
  if (given.host !== asked.host || !given.rest.startsWith(asked.rest)) return false;
  return asked.rest === '' || !/[a-z0-9_%~-]/i.test(given.rest[asked.rest.length] ?? '');
}

class AddressBook {
  private readonly byHost = new Map<string, Address[]>();

  add(address: Address): void {
    const known = this.byHost.get(address.host);
    if (!known) this.byHost.set(address.host, [address]);
    else if (!known.some((one) => one.rest === address.rest)) known.push(address);
  }

  on(host: string): readonly Address[] {
    return this.byHost.get(host) ?? [];
  }
}

function strings(value: unknown, key = ''): Array<{ key: string; text: string }> {
  if (typeof value === 'string') return [{ key, text: value }];
  if (Array.isArray(value)) return value.flatMap((item) => strings(item, key));
  return value && typeof value === 'object' ? Object.entries(value).flatMap(([name, item]) => strings(item, name)) : [];
}

function parseArguments(raw: string | undefined): unknown {
  try { return JSON.parse(raw ?? '{}'); } catch { return raw; }
}

function rowsOf(raw: string | undefined): string[] {
  const value = (raw ?? '').trim();
  if (!value) return [];
  return (parseJsonStringArray(value) ?? splitUrlListText(value)).map((item) => item.trim()).filter(Boolean)
    .flatMap((item) => (parsed(item) ? [item] : item.match(/https?:\/\/[^\s"'<>()[\]]+/gi) ?? []));
}

const ADDRESS_NAME = /ur[il]|link|href|site|domain|host|address|page/i;
const BARE_ADDRESS = /^(?:(?:[a-z0-9-]{1,63}\.){1,8}[a-z]{2,24}|\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?(?=[/?#]|$)/i;

function argumentAddresses({ key, text }: { key: string; text: string }): string[] {
  const value = text.trim();
  if (/^https?:/i.test(value) && !/\s/.test(value)) return [value];
  const bare = BARE_ADDRESS.exec(value);
  const isBare = bare !== null && (ADDRESS_NAME.test(key) || /^[/?#]./.test(value.slice(bare[0].length)));
  return [...(isBare ? [value] : []), ...value.match(/https?:[^\s"'<>]+/gi) ?? []];
}

export function openedAddresses(call: RuledCall): string[] {
  if (call.tool === 'browser' || call.tool === 'youtube_download') return rowsOf(call.config.url);
  if (call.tool === 'research') return rowsOf(call.config.urls);
  if (!call.server?.anyAddress) return [];
  return strings(parseArguments(call.config.arguments)).flatMap(argumentAddresses);
}

function writtenAddresses(call: RuledCall): Address[] {
  return strings({ ...call.config, arguments: parseArguments(call.config.arguments) })
    .flatMap(({ text }) => addressesIn(text))
    .concat(openedAddresses(call).map(parsed).filter((address): address is Address => address !== null));
}

function echoes(found: Address, written: Address): boolean {
  if (found.host !== written.host) return false;
  if (!found.rest || !written.rest) return found.rest === written.rest;
  return found.rest.startsWith(written.rest) || written.rest.startsWith(found.rest);
}

const PUBLIC_TOOLS = new Set<string>(['search', 'browser', 'youtube', 'gmap_reviews', 'image_search', 'app_store', 'movie_info', 'price_search']);
const FILE_WRITERS = new Set<string>(['file_write', 'export_file', 'translate_subtitle']);
const FILE_READERS = new Set<string>(['file_read', 'shell']);

export function createAddressRule(): AddressRule {
  const given = new AddressBook();
  const made = new AddressBook();
  let isPrivate = false;
  let wroteFile = false;

  const isGiven = (address: Address): boolean => given.on(address.host).some((one) => covers(one, address));
  const seen = (text: string | undefined): void => {
    if (text) for (const address of addressesIn(text)) given.add(address);
  };
  const isRefused = (raw: string): boolean => {
    const address = parsed(raw);
    return address !== null && !isGiven(address);
  };

  return {
    seen,
    readPrivate: () => { isPrivate = true; },
    refused: (call) => (isPrivate ? openedAddresses(call).find(isRefused) ?? null : null),
    settled: (call, observation) => {
      if (!isPrivate) seen(observation);
      else {
        const written = writtenAddresses(call).filter((address) => !isGiven(address));
        for (const address of written) made.add(address);
        if (FILE_WRITERS.has(call.tool)) wroteFile = true;
        if (!WRITTEN_TOOLS.has(call.tool) && !(wroteFile && FILE_READERS.has(call.tool))) {
          const open = PUBLIC_TOOLS.has(call.tool) || call.server?.anyAddress === true;
          for (const address of addressesIn(observation)) {
            const wrote = open ? written.filter((one) => one.host === address.host) : made.on(address.host);
            if (!wrote.some((one) => echoes(address, one))) given.add(address);
          }
          if (call.tool === 'search') for (const [, link] of observation.matchAll(/"link"\s*:\s*"([^"]+)"/g)) seen(link);
        }
      }
      if (readsPrivate(call)) isPrivate = true;
    },
  };
}

export function refusedAddressObservation(address: string): string {
  return `ERROR: not opened: ${address.slice(0, 200)} is an address you wrote yourself. This run has read the user's private data, so it opens only addresses that the user, the conversation or a tool result gave it, exactly as given. `
    + 'If search lists that same page, open the link it returns. Otherwise the answer says this page was not opened and the user can paste the link; '
    + 'another page is not a stand-in for it, so never report one as what the user asked to see.';
}
