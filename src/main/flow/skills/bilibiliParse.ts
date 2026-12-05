import { LOW_AAC_MAX_KBPS, withLowAudio } from '../../../shared/ytdl';
import type { SizeLimit, YtdlChoice, YtdlDestination } from '../../../shared/ytdl';
import { arr, num, obj, str } from './jsonPick';
import type { Json } from './jsonPick';

export interface BilibiliVideoData {
  bvid: string;
  aid: number;
  title: string;
  owner: string;
  pubdate: number;
  desc: string;
  durationS: number;
  cid: number;
  part: number;
  parts: number;
  cover: string;
}

const BV_ID = /^BV1[1-9A-HJ-NP-Za-km-z]{9}$/;

export function httpsCover(url: string): string {
  if (/^https:\/\//i.test(url)) return url;
  if (/^http:\/\//i.test(url)) return `https://${url.slice('http://'.length)}`;
  if (url.startsWith('//')) return `https:${url}`;
  return '';
}

export function readVideoData(raw: unknown, part: number): BilibiliVideoData | null {
  const data = obj(raw);
  const bvid = str(data?.bvid);
  if (!data || !BV_ID.test(bvid)) return null;
  const pages = arr(data.pages).map(obj).filter((page): page is Json => page !== undefined);
  const page = pages.length > 0 ? pages.find((p) => num(p.page) === part) : undefined;
  if (pages.length > 0 ? !page : part !== 1) return null;
  const cid = num(page?.cid) || num(data.cid);
  if (!cid) return null;
  const title = str(data.title);
  const partName = pages.length > 1 ? str(page?.part) : '';
  return {
    bvid,
    aid: num(data.aid),
    title: partName ? `${title} (P${part} ${partName})` : title,
    owner: str(obj(data.owner)?.name),
    pubdate: num(data.pubdate),
    desc: str(data.desc),
    durationS: num(page?.duration) || num(data.duration),
    cid,
    part,
    parts: Math.max(1, pages.length),
    cover: httpsCover(str(data.pic)),
  };
}

function flagged(value: unknown): boolean {
  return value === true || (typeof value === 'number' && value !== 0);
}

export function isPaidVideo(raw: unknown): boolean {
  const data = obj(raw);
  const rights = obj(data?.rights);
  return flagged(rights?.pay) || flagged(rights?.ugc_pay) || flagged(rights?.arc_pay)
    || flagged(data?.is_chargeable_season) || flagged(data?.is_upower_exclusive);
}

export function isPreviewPlayurl(playurl: unknown): boolean {
  return flagged(obj(obj(playurl)?.data)?.is_preview);
}

export type BilibiliMissing = 'notFound' | 'hidden' | 'unknown';

export function missingReason(code: number | null): BilibiliMissing {
  if (code === -404 || code === -400) return 'notFound';
  if (code === 62002 || code === 62004 || code === 62012 || code === -403) return 'hidden';
  return 'unknown';
}

const QN_LINES: Readonly<Record<number, readonly [lines: number, fps?: number]>> = {
  6: [240],
  16: [360],
  32: [480],
  64: [720],
  74: [720, 60],
  80: [1080],
  112: [1080],
  116: [1080, 60],
  120: [2160],
  125: [2160],
  126: [2160],
  127: [4320],
};

function linesFromDescription(qn: number, formats: readonly Json[]): readonly [number, number?] | null {
  const format = formats.find((f) => num(f.quality) === qn);
  const match = /(\d{3,4})P(\d{2})?/i.exec(str(format?.new_description) || str(format?.display_desc));
  return match ? [Number(match[1]), match[2] ? Number(match[2]) : undefined] : null;
}

export interface AvcStream {
  lines: number;
  fps: number;
  width: number;
  height: number;
  bandwidth: number;
  entry: Json;
}

export function avcStreams(playurl: unknown): AvcStream[] {
  const data = obj(obj(playurl)?.data);
  const formats = arr(data?.support_formats).map(obj).filter((f): f is Json => f !== undefined);
  const best = new Map<number, AvcStream>();
  for (const entry of arr(obj(data?.dash)?.video).map(obj)) {
    if (!entry || !str(entry.codecs).startsWith('avc1')) continue;
    const qn = num(entry.id);
    const known = QN_LINES[qn] ?? linesFromDescription(qn, formats);
    if (!known) continue;
    const [lines, qnFps] = known;
    const fps = qnFps ?? Math.round(Number(str(entry.frameRate) || str(entry.frame_rate)) || 0);
    const stream: AvcStream = { lines, fps, width: num(entry.width), height: num(entry.height), bandwidth: num(entry.bandwidth), entry };
    const held = best.get(lines);
    const kept = !held || stream.bandwidth > held.bandwidth ? stream : held;
    best.set(lines, { ...kept, fps: Math.max(stream.fps, held?.fps ?? 0) });
  }
  return [...best.values()].sort((a, b) => a.lines - b.lines);
}

export function apiCode(answer: unknown): number | null {
  const code = obj(answer)?.code;
  return typeof code === 'number' ? code : null;
}

const SMALL_LINES = 360;

export function playurlTimelength(playurl: unknown, durationS: number): number {
  return num(obj(obj(playurl)?.data)?.timelength) || durationS * 1_000;
}

export function streamBytes(bandwidth: number, timelength: number): number | null {
  return timelength > 0 && bandwidth > 0 ? Math.round((bandwidth * timelength) / 1_000 / 8) : null;
}

export function bilibiliChoices(
  playurl: unknown,
  includeSmall = false,
  durationS = 0,
  destination: YtdlDestination = 'local',
  limitBytes?: SizeLimit,
): YtdlChoice[] {
  const data = obj(obj(playurl)?.data);
  const dash = obj(data?.dash);
  const audios = arr(dash?.audio).map(obj).filter((a): a is Json => a !== undefined);
  const audioBandwidth = Math.max(0, ...audios.map((a) => num(a.bandwidth)));
  const aacBandwidths = audios.filter((a) => str(a.codecs).startsWith('mp4a')).map((a) => num(a.bandwidth));
  const aac = aacBandwidths.length > 0;
  const lowBandwidths = aacBandwidths.filter((b) => b > 0 && b <= LOW_AAC_MAX_KBPS * 1_000);
  const lowBandwidth = lowBandwidths.length > 0 ? Math.max(...lowBandwidths) : null;
  const timelength = playurlTimelength(playurl, durationS);
  const bytes = (bandwidth: number, audio: number): number | null => (bandwidth > 0 ? streamBytes(bandwidth + audio, timelength) : null);
  const choices: YtdlChoice[] = avcStreams(playurl).map((stream) => withLowAudio({
    quality: stream.lines,
    label: stream.fps > 30 ? `${stream.lines}p${stream.fps}` : `${stream.lines}p`,
    sizeBytes: bytes(stream.bandwidth, audioBandwidth),
    portrait: stream.height > stream.width,
    telegramPlayable: aac,
  }, lowBandwidth === null ? null : bytes(stream.bandwidth, lowBandwidth), destination, limitBytes));
  choices.sort((a, b) => a.quality - b.quality);
  if (includeSmall) return choices;
  const large = choices.filter((c) => c.quality >= SMALL_LINES);
  return large.length > 0 ? large : choices;
}
