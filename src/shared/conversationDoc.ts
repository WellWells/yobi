import { fencedLines } from './markdownFences';
import { repairSplitTableRows } from './markdownTableRepair';
import { buildShareTurns } from './shareTurns';
import type { ShareTurnLabels } from './shareTurns';
import type { MemoryNote } from './userMemory';
import type { TurnPostCard } from './postCard';
import type { TurnProviderSwitch } from './providerFallback';
import { YTDL_CHAT_FLOW_ID, turnButtonCommands } from './builtinFlows';
import { parseYoutubeSearchUrl } from './linkSites/youtubeSearchLinks';
import { strictYoutubeVideoId } from './youtubeUrl';
import { isStoryLink, parseXMediaInput } from './xMedia';
import { isLocalFilePath, turnMediaKind } from './turnMedia';
import { BUILTIN_AGENT_COMMAND } from './types';
import { cleanRecap } from './recap';
import { readPlaceButtons, type PlaceAction, type TurnPlace } from './placeLine';

export interface ThreadMeta {
  v: 1;
  id?: string;
  provider?: string;
  threadUrl?: string;
  threadTurns?: number;
  threadAt?: string;
  summary?: string;
  summarizedTurns?: number;
  mcp?: string[];
  kb?: string[];
  kbOnly?: boolean;
  kbFiles?: Record<string, string[]>;
  web?: boolean;
  agent?: boolean;
  map?: MapPlaceRef;
  notion?: NotionLink;
  pinned?: boolean;
}

export interface NotionLink {
  server: string;
  page: string;
  url: string;
  icon?: string;
  at: string;
}

export interface MapPlaceRef {
  url: string;
  place: string;
}

export function readMapPlaceRef(thread: ThreadMeta): MapPlaceRef | undefined {
  const raw: unknown = thread.map;
  if (!raw || typeof raw !== 'object') return undefined;
  const { url, place } = raw as Record<string, unknown>;
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url) || typeof place !== 'string') return undefined;
  return { url, place };
}

export interface TurnMeta {
  lyrics?: string;
  p?: string;
  t?: string;
  d?: number;
  m?: 'native' | 'replay';
  fb?: 1;
  sw?: TurnProviderSwitch;
  c?: string;
  a?: string[];
  af?: string[];
  dropped?: number;
  summarized?: number;
  ti?: number;
  to?: number;
  tx?: 1;
  tc?: number;
  r?: string;
  st?: string;
  ch?: string[];
  mem?: MemoryNote[];
  sent?: string;
  rc?: string;
  ed?: string;
  tr?: TurnTranslation;
  bt?: TurnButton[];
  fl?: string[];
  mv?: string[];
  xp?: string;
  pl?: TurnPlace;
  pc?: TurnPostCard;
  dt?: 1;
  sh?: TurnShell;
  err?: string;
}

export interface TurnShell {
  s: string;
  w: string;
  to?: string;
  x?: number;
  k?: 1;
}

const STEP_TITLE_MAX = 60;

export function readStepTitle(meta: Pick<TurnMeta, 'st'> | undefined): string | null {
  const title: unknown = meta?.st;
  return typeof title === 'string' ? cleanRecap(title, STEP_TITLE_MAX) || null : null;
}

const TURN_FAILURE_MAX = 600;

export function readTurnFailure(meta: Pick<TurnMeta, 'err'> | undefined): string | null {
  const reason: unknown = meta?.err;
  if (typeof reason !== 'string') return null;
  return [...reason.trim()].slice(0, TURN_FAILURE_MAX).join('');
}

export function isFailedTurn(turn: Pick<ConversationTurn, 'response' | 'meta'>): boolean {
  return !turn.response.trim() && readTurnFailure(turn.meta) !== null;
}

export function threadTurnCount(turns: readonly ConversationTurn[]): number {
  return turns.reduce((count, turn) => count + (isFailedTurn(turn) ? 0 : 1), 0);
}

const MAX_TURN_FILES = 20;

export function readTurnXPost(meta: TurnMeta | undefined): string | null {
  const raw: unknown = meta?.xp;
  if (typeof raw !== 'string') return null;
  const post = parseXMediaInput(raw.trim());
  return post && !post.prompt && !isStoryLink(post) ? post.url : null;
}

export function readTurnPlace(meta: TurnMeta | undefined): { link: string; actions: PlaceAction[] } | null {
  return readPlaceButtons(meta?.pl);
}

export function readTurnFiles(meta: TurnMeta | undefined): string[] {
  return absolutePaths(meta?.fl);
}

export function revealTargets(files: readonly string[]): string[] {
  const seen = new Set<string>();
  return files.filter((file) => {
    const folder = file.replace(/[\\/][^\\/]*$/, '');
    if (seen.has(folder)) return false;
    seen.add(folder);
    return true;
  });
}

export function readTurnMedia(meta: TurnMeta | undefined): string[] {
  return absolutePaths(meta?.mv);
}

function absolutePaths(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((f): f is string => typeof f === 'string' && isLocalFilePath(f))
    .slice(0, MAX_TURN_FILES);
}

export interface TurnAttachment {
  name: string;
  path?: string;
}

export function readTurnAttachments(meta: Pick<TurnMeta, 'a' | 'af'> | undefined): TurnAttachment[] {
  const names: unknown = meta?.a;
  if (!Array.isArray(names)) return [];
  const files: unknown = meta?.af;
  const paths: unknown[] = Array.isArray(files) ? files : [];
  return names.flatMap((name: unknown, index): TurnAttachment[] => {
    if (typeof name !== 'string' || !name) return [];
    const [file] = absolutePaths([paths[index]]);
    return [file ? { name, path: file } : { name }];
  });
}

export interface TurnButton {
  l: string;
  i: string;
  p?: string;
}

const MAX_TURN_BUTTONS = 12;

function isYoutubeListLine(line: string): boolean {
  const [command, link, ...more] = line.split(' ');
  if (command !== `/${YTDL_CHAT_FLOW_ID}` || !link || more.length > 0) return false;
  return strictYoutubeVideoId(link) !== null || parseYoutubeSearchUrl(link) !== null;
}

export function readTurnButtons(meta: TurnMeta | undefined): TurnButton[] {
  const raw: unknown = meta?.bt;
  const command = (meta?.c ?? '').trim();
  if (!Array.isArray(raw) || !command) return [];
  const allowed = turnButtonCommands(command).map((c) => `/${c}`);
  const agentTurn = command === BUILTIN_AGENT_COMMAND || Boolean(meta?.r);
  return raw
    .filter((b): b is TurnButton => Boolean(b) && typeof (b as TurnButton).l === 'string' && typeof (b as TurnButton).i === 'string')
    .filter((b) => b.l.trim() && (allowed.some((own) => b.i.trim() === own || b.i.trim().startsWith(`${own} `)) || (agentTurn && isYoutubeListLine(b.i.trim()))))
    .slice(0, MAX_TURN_BUTTONS)
    .map((b) => {
      const [picture] = absolutePaths([b.p]);
      return { l: b.l, i: b.i, ...(picture && turnMediaKind(picture) === 'image' ? { p: picture } : {}) };
    });
}

export interface TurnTranslation {
  to: string;
  text: string;
  h: string;
  by: 'ai' | 'opencc' | 'microsoft';
  p?: string;
  at: string;
  unmatched?: true;
}

export function promptAsSent(turn: ConversationTurn): string {
  const sent: unknown = turn.meta.sent;
  return typeof sent === 'string' && sent.trim() ? sent : turn.prompt;
}

const MARKER_UNSAFE = new RegExp('[<>\\u2028\\u2029]', 'g');

export function stringifyMarker(value: object): string {
  return JSON.stringify(value).replace(
    MARKER_UNSAFE,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

export function attachmentMetaNames(paths: readonly string[]): string[] {
  return paths
    .map((entry) => (entry.split(/[\\/]/).pop() ?? '').replace(/-->/g, '--').trim())
    .filter(Boolean);
}

export interface ConversationHeadingAliases {
  provider: Set<string>;
  time: Set<string>;
  prompt: Set<string>;
  response: Set<string>;
}

export interface ConversationTurn {
  prompt: string;
  response: string;
  meta: TurnMeta;
}

export interface ConversationDoc {
  title: string | null;
  provider: string | null;
  time: string | null;
  thread: ThreadMeta;
  turns: ConversationTurn[];
}

export interface TurnLabels {
  prompt: string;
  response: string;
}

type HeadingKind = 'provider' | 'time' | 'prompt' | 'response';

interface ScannedLine {
  heading: HeadingKind | null;
  isHeading: boolean;
  marker: 'thread' | 'turn' | null;
  markerJson: string | null;
  fenced: boolean;
}

const MARKER_RE = /^<!--\s*yobi:(thread|turn)\s+(\{.*\})\s*-->$/;
const H1_RE = /^#\s+(.+)$/;
const H2_RE = /^##\s+(.+)$/;
const ESCAPED_HEADING_RE = /^\\(?=#)/;

function splitLines(raw: string): string[] {
  return raw.split(/\r?\n/);
}

const BOM = '\uFEFF';

function withoutBom(raw: string): string {
  return raw.startsWith(BOM) ? raw.slice(BOM.length) : raw;
}

export function withLeadingBom<T extends string | null>(raw: string, edit: (body: string) => T): T {
  if (!raw.startsWith(BOM)) return edit(raw);
  const edited = edit(withoutBom(raw));
  return (edited === null ? edited : `${BOM}${edited}`) as T;
}

export function withConversationTitle(raw: string, title: string): string | null {
  const heading = `# ${title}`;
  return withLeadingBom(raw, (body) => {
    const lines = body.split('\n');
    const firstLine = lines[0]?.trim() ?? '';
    if (firstLine === heading) return null;
    if (/^#\s+/.test(firstLine)) {
      lines[0] = lines[0]?.endsWith('\r') ? `${heading}\r` : heading;
    } else {
      lines.unshift(heading, '');
    }
    return lines.join('\n');
  });
}

function classify(heading: string, aliases: ConversationHeadingAliases): HeadingKind | null {
  if (aliases.provider.has(heading)) return 'provider';
  if (aliases.time.has(heading)) return 'time';
  if (aliases.prompt.has(heading)) return 'prompt';
  if (aliases.response.has(heading)) return 'response';
  return null;
}

function scan(lines: string[], aliases: ConversationHeadingAliases): ScannedLine[] {
  const fenced = fencedLines(lines);
  return lines.map((line, index) => {
    const plain = (isFenced: boolean): ScannedLine => ({
      heading: null, isHeading: false, marker: null, markerJson: null, fenced: isFenced,
    });
    if (fenced[index]) return plain(true);

    const markerMatch = MARKER_RE.exec(line.trim());
    if (markerMatch) {
      return {
        heading: null,
        isHeading: false,
        marker: markerMatch[1] === 'thread' ? 'thread' : 'turn',
        markerJson: markerMatch[2],
        fenced: false,
      };
    }

    const h2 = H2_RE.exec(line);
    if (!h2) return plain(false);
    return {
      heading: classify(h2[1].trim(), aliases),
      isHeading: true,
      marker: null,
      markerJson: null,
      fenced: false,
    };
  });
}

export function extractTurnMetas(raw: string): TurnMeta[] {
  const lines = splitLines(withoutBom(raw));
  const fenced = fencedLines(lines);
  const metas: TurnMeta[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (fenced[i]) continue;
    const match = MARKER_RE.exec(lines[i].trim());
    if (match?.[1] === 'turn') metas.push(parseMarkerJson(match[2]) as TurnMeta);
  }
  return metas;
}

function parseMarkerJson(json: string | null): Record<string, unknown> {
  if (!json) return {};
  try {
    const parsed: unknown = JSON.parse(json);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function sectionValue(lines: string[], scanned: ScannedLine[], headingIdx: number): string | null {
  if (headingIdx < 0) return null;
  let end = lines.length;
  for (let i = headingIdx + 1; i < lines.length; i++) {
    if (scanned[i].isHeading || scanned[i].marker !== null) { end = i; break; }
  }
  return lines.slice(headingIdx + 1, end).join('\n').trim() || null;
}

function previousMeaningfulLine(lines: string[], index: number): number {
  for (let i = index - 1; i >= 0; i--) {
    if (lines[i].trim() === '') continue;
    return i;
  }
  return -1;
}

interface TurnSpan {
  start: number;
  markerLine: number;
  responseIdx: number;
  end: number;
}

function locateTurns(lines: string[], scanned: ScannedLine[]): TurnSpan[] {
  const firstTurnMarker = scanned.findIndex((info) => info.marker === 'turn');
  const starts: { start: number; markerLine: number }[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (scanned[i].heading !== 'prompt') continue;
    const prev = previousMeaningfulLine(lines, i);
    const markerLine = prev >= 0 && scanned[prev].marker === 'turn' ? prev : -1;
    if (firstTurnMarker < 0 || i < firstTurnMarker || markerLine >= 0) starts.push({ start: i, markerLine });
  }
  return starts.map(({ start, markerLine }, index) => {
    const next = starts[index + 1];
    const end = next ? (next.markerLine >= 0 ? next.markerLine : next.start) : lines.length;
    let responseIdx = -1;
    for (let i = start + 1; i < end; i++) {
      if (scanned[i].heading === 'response') { responseIdx = i; break; }
    }
    return { start, markerLine, responseIdx, end };
  });
}

export function parseConversationDoc(
  raw: string,
  aliases: ConversationHeadingAliases,
): ConversationDoc {
  const lines = splitLines(withoutBom(raw));
  const scanned = scan(lines, aliases);

  let title: string | null = null;
  let providerIdx = -1;
  let timeIdx = -1;
  let threadIdx = -1;

  for (let i = 0; i < lines.length; i++) {
    const info = scanned[i];
    if (info.marker === 'thread' && threadIdx < 0) threadIdx = i;
    if (title === null && !info.fenced && !info.isHeading && info.marker === null) {
      const h1 = H1_RE.exec(lines[i]);
      if (h1) title = h1[1].trim();
    }
    if (info.heading === 'provider' && providerIdx < 0) providerIdx = i;
    if (info.heading === 'time' && timeIdx < 0) timeIdx = i;
  }

  const rawThread = parseMarkerJson(threadIdx >= 0 ? scanned[threadIdx].markerJson : null);
  const thread: ThreadMeta = { ...(rawThread as Omit<ThreadMeta, 'v'>), v: 1 };

  const turns: ConversationTurn[] = locateTurns(lines, scanned).map(({ start, markerLine, responseIdx, end }) => {
    const promptEnd = responseIdx >= 0 ? responseIdx : end;
    const prompt = unescapeSectionHeadings(lines.slice(start + 1, promptEnd).join('\n').trim());
    const response = responseIdx >= 0
      ? unescapeSectionHeadings(lines.slice(responseIdx + 1, end).join('\n').trim())
      : '';
    const meta = markerLine >= 0
      ? (parseMarkerJson(scanned[markerLine].markerJson) as TurnMeta)
      : {};
    return { prompt, response, meta };
  });

  return {
    title,
    provider: sectionValue(lines, scanned, providerIdx),
    time: sectionValue(lines, scanned, timeIdx),
    thread,
    turns,
  };
}

export function latestTurnProvider(turns: readonly ConversationTurn[]): string | null {
  for (let i = turns.length - 1; i >= 0; i--) {
    const provider: unknown = turns[i].meta.p;
    if (typeof provider === 'string' && provider.trim()) return provider.trim();
  }
  return null;
}

export function visibleConversationText(
  raw: string,
  aliases: ConversationHeadingAliases,
  doc: ConversationDoc = parseConversationDoc(raw, aliases),
): string {
  if (doc.turns.length > 0) {
    const attachments = (meta: TurnMeta): string[] => (Array.isArray(meta.a)
      ? meta.a.filter((name): name is string => typeof name === 'string')
      : []);
    return [
      doc.title ?? '',
      ...doc.turns.flatMap((turn) => [turn.prompt, ...attachments(turn.meta), turn.response]),
    ].join('\n');
  }
  const lines = splitLines(withoutBom(raw));
  const scanned = scan(lines, aliases);
  const kept: string[] = [];
  let inMetaSection = false;
  lines.forEach((line, index) => {
    const info = scanned[index];
    if (info.marker !== null) return;
    if (info.isHeading) {
      inMetaSection = info.heading === 'provider' || info.heading === 'time';
      if (info.heading !== null) return;
    }
    if (!inMetaSection) kept.push(line);
  });
  return kept.join('\n');
}

export function escapeSectionHeadings(text: string, labels: TurnLabels): string {
  const guarded = new Set([labels.prompt.trim(), labels.response.trim()]);
  return splitLines(text)
    .map((line) => {
      const h2 = H2_RE.exec(line);
      return h2 && guarded.has(h2[1].trim()) ? `\\${line}` : line;
    })
    .join('\n');
}

function unescapeSectionHeadings(text: string): string {
  return text
    .split('\n')
    .map((line) => line.replace(ESCAPED_HEADING_RE, ''))
    .join('\n');
}

export function appendTurn(
  raw: string,
  turn: { prompt: string; response: string; meta: TurnMeta },
  labels: TurnLabels,
): string {
  const body = raw.replace(/\s+$/, '');
  const block = [
    `<!-- yobi:turn ${stringifyMarker(turn.meta ?? {})} -->`,
    `## ${labels.prompt}`,
    '',
    escapeSectionHeadings(withoutMarkerLines(turn.prompt.trim()), labels),
    '',
    `## ${labels.response}`,
    '',
    repairSplitTableRows(withoutMarkerLines(turn.response.trim())),
    '',
  ];
  return body ? [body, '', ...block].join('\n') : block.join('\n');
}

export function withoutMarkerLines(text: string): string {
  const lines = splitLines(text);
  const fenced = fencedLines(lines);
  return lines.filter((line, i) => fenced[i] || !MARKER_RE.test(line.trim())).join('\n');
}

function turnMarkerLine(meta: TurnMeta): string {
  return `<!-- yobi:turn ${stringifyMarker(meta)} -->`;
}

export function replaceTurnResponse(
  raw: string,
  aliases: ConversationHeadingAliases,
  index: number,
  response: string,
  meta: TurnMeta,
): string | null {
  return withLeadingBom(raw, (body) => withTurnResponse(body, aliases, index, response, meta));
}

function withTurnResponse(
  raw: string,
  aliases: ConversationHeadingAliases,
  index: number,
  response: string,
  meta: TurnMeta,
): string | null {
  const lines = splitLines(raw);
  const scanned = scan(lines, aliases);
  const spans = locateTurns(lines, scanned);
  const target = spans[index];
  if (!target || target.responseIdx < 0) return null;

  const body = splitLines(withoutMarkerLines(repairSplitTableRows(response.trim())));

  const inserts = new Map<number, string>();
  if (target.markerLine >= 0) {
    lines[target.markerLine] = turnMarkerLine(meta);
  } else {
    spans.slice(index).forEach((span, offset) => {
      if (span.markerLine < 0) inserts.set(span.start, turnMarkerLine(offset === 0 ? meta : {}));
    });
  }

  const bodyStart = target.responseIdx + 1;
  const replacement = ['', ...body, ''];
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (i === bodyStart) {
      out.push(...replacement);
      if (target.end > bodyStart) {
        i = target.end - 1;
        continue;
      }
    }
    const marker = inserts.get(i);
    if (marker) out.push(marker);
    out.push(lines[i]);
  }
  if (bodyStart >= lines.length) out.push(...replacement);
  return out.join('\n');
}

export function replaceTurnMeta(
  raw: string,
  aliases: ConversationHeadingAliases,
  index: number,
  meta: TurnMeta,
): string | null {
  return withLeadingBom(raw, (body) => withTurnMeta(body, aliases, index, meta));
}

function withTurnMeta(
  raw: string,
  aliases: ConversationHeadingAliases,
  index: number,
  meta: TurnMeta,
): string | null {
  const lines = splitLines(raw);
  const scanned = scan(lines, aliases);
  const spans = locateTurns(lines, scanned);
  const target = spans[index];
  if (!target) return null;
  if (target.markerLine >= 0) {
    lines[target.markerLine] = turnMarkerLine(meta);
    return lines.join('\n');
  }
  const inserts = new Map<number, string>();
  spans.slice(index).forEach((span, offset) => {
    if (span.markerLine < 0) inserts.set(span.start, turnMarkerLine(offset === 0 ? meta : {}));
  });
  return lines.flatMap((line, i) => {
    const marker = inserts.get(i);
    return marker ? [marker, line] : [line];
  }).join('\n');
}

export function truncateTurnsFrom(
  raw: string,
  aliases: ConversationHeadingAliases,
  index: number,
): string | null {
  return withLeadingBom(raw, (body) => {
    const lines = splitLines(body);
    const target = locateTurns(lines, scan(lines, aliases))[index];
    if (!target) return null;
    const cut = target.markerLine >= 0 ? target.markerLine : target.start;
    const eol = body.includes('\r\n') ? '\r\n' : '\n';
    const kept = lines.slice(0, cut).join(eol).replace(/\s+$/, '');
    return kept ? `${kept}${eol}` : '';
  });
}

export function removeTurnAt(
  raw: string,
  aliases: ConversationHeadingAliases,
  index: number,
): string | null {
  return withLeadingBom(raw, (body) => {
    const lines = splitLines(body);
    const target = locateTurns(lines, scan(lines, aliases))[index];
    if (!target) return null;
    const cut = target.markerLine >= 0 ? target.markerLine : target.start;
    const eol = body.includes('\r\n') ? '\r\n' : '\n';
    const before = lines.slice(0, cut).join(eol).replace(/\s+$/, '');
    const after = lines.slice(target.end).join(eol);
    if (!after.trim()) return before ? `${before}${eol}` : '';
    return before ? `${before}${eol}${eol}${after}` : after;
  });
}

export function stripConversationMarkers(raw: string): string {
  return splitLines(withoutBom(raw)).filter((line) => !MARKER_RE.test(line.trim())).join('\n');
}

function withoutMetaSections(raw: string, aliases: ConversationHeadingAliases): string {
  const lines = splitLines(withoutBom(raw));
  const scanned = scan(lines, aliases);
  const kept: string[] = [];
  let dropping = false;
  let sawValue = false;
  for (let i = 0; i < lines.length; i++) {
    const info = scanned[i];
    if (info.marker !== null) { dropping = false; continue; }
    if (info.isHeading) {
      dropping = info.heading === 'provider' || info.heading === 'time';
      sawValue = false;
      if (dropping) continue;
    }
    if (dropping) {
      const blank = lines[i].trim() === '';
      if (blank && sawValue) dropping = false;
      else if (!blank) sawValue = true;
      continue;
    }
    kept.push(lines[i]);
  }
  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function buildShareMarkdown(
  raw: string,
  aliases: ConversationHeadingAliases,
  labels: ShareTurnLabels,
): string {
  const doc = parseConversationDoc(raw, aliases);
  if (doc.turns.length === 0) return withoutMetaSections(raw, aliases);

  let provider = doc.provider?.trim() || null;
  const turns = doc.turns.filter((turn) => !isFailedTurn(turn)).map((turn) => {
    const own: unknown = turn.meta.p;
    if (typeof own === 'string' && own.trim()) provider = own.trim();
    return { prompt: turn.prompt, response: turn.response, provider };
  });
  return buildShareTurns(doc.title, turns, labels);
}

const NO_HEADING_ALIASES: ConversationHeadingAliases = {
  provider: new Set(), time: new Set(), prompt: new Set(), response: new Set(),
};

export function hasThreadMetaAnchor(raw: string): boolean {
  const lines = splitLines(withoutBom(raw));
  const scanned = scan(lines, NO_HEADING_ALIASES);
  return scanned.some((info, index) => info.marker === 'thread' || (!info.fenced && H1_RE.test(lines[index])));
}

export function writeThreadMeta(raw: string, meta: ThreadMeta): string {
  const line = `<!-- yobi:thread ${stringifyMarker({ ...meta, v: 1 })} -->`;
  return withLeadingBom(raw, (body) => {
    const lines = splitLines(body);
    const scanned = scan(lines, NO_HEADING_ALIASES);

    const existing = scanned.findIndex((info) => info.marker === 'thread');
    if (existing >= 0) {
      lines[existing] = line;
      return lines.join('\n');
    }

    const h1 = lines.findIndex((candidate, index) => !scanned[index].fenced && H1_RE.test(candidate));
    if (h1 < 0) return [line, '', body].join('\n');
    lines.splice(h1 + 1, 0, '', line);
    return lines.join('\n');
  });
}

export function removeThreadMeta(raw: string): string {
  return withLeadingBom(raw, (body) => {
    const lines = splitLines(body);
    const scanned = scan(lines, NO_HEADING_ALIASES);
    const index = scanned.findIndex((info) => info.marker === 'thread');
    if (index < 0) return body;
    if (index > 0 && lines[index - 1].trim() === '') lines.splice(index - 1, 2);
    else if (lines[index + 1]?.trim() === '') lines.splice(index, 2);
    else lines.splice(index, 1);
    return lines.join('\n');
  });
}
