import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { YtdlProgressSample } from '../../shared/ytdl';
import { extractMp3 } from './extractAudio';
import { byteBudget, fetchPlanToFile } from './segmentFetch';
import type { ByteBudget } from './segmentFetch';
import type { StreamRequestOptions } from './streamFetch';
import { MuxError, defaultMuxDeps, muxStreams } from './streamMux';
import type { StreamMuxDeps } from './streamMux';
import { planExactBytes, progressivePlan } from './streamTypes';
import type { FetchLimit, SegmentPlan } from './streamTypes';
import { probeMedia } from './ytdlpInvoke';
import type { MediaProbe, YtdlpDownloadResult } from './ytdlpInvoke';

export type StreamOutput = 'mp4' | 'm4a' | 'mp3';

export interface StreamDownloadRequest {
  label: string;
  jobDir: string;
  video?: SegmentPlan;
  audio?: SegmentPlan;
  output: StreamOutput;
  mp3?: { bitrateKbps: number; title: string; artist: string; coverUrl?: string };
  request: StreamRequestOptions;
  concurrency?: number;
  estimateBytes?: number | null;
  fetchLimit?: FetchLimit;
  onProgress?: (sample: YtdlProgressSample) => void;
  onPostprocess?: () => void;
  onLog?: (line: string) => void;
}

export interface StreamDownloadDeps {
  mux: StreamMuxDeps;
  extractMp3: typeof extractMp3;
  probe: (file: string) => Promise<MediaProbe | null>;
  retryDelayMs: number;
}

const defaultDeps: StreamDownloadDeps = { mux: defaultMuxDeps, extractMp3, probe: probeMedia, retryDelayMs: 1_000 };

function check(request: StreamDownloadRequest): void {
  if (request.output === 'mp4' && !request.video) throw new MuxError('an MP4 needs a video stream');
  if (request.output !== 'mp4' && !request.audio && !request.video) throw new MuxError('an audio file needs a stream with sound');
  if (request.output === 'mp3' && !request.mp3) throw new MuxError('an MP3 needs its bitrate and tags');
}

function totalOf(request: StreamDownloadRequest): number | null {
  if (request.estimateBytes !== undefined && request.estimateBytes !== null) return request.estimateBytes;
  const plans = [request.video, request.audio].filter((p): p is SegmentPlan => p !== undefined);
  const sizes = plans.map(planExactBytes);
  return sizes.every((s): s is number => s !== null) ? sizes.reduce((a, b) => a + b, 0) : null;
}

async function fetchCover(request: StreamDownloadRequest, deps: StreamDownloadDeps, budget: ByteBudget | undefined): Promise<string | undefined> {
  const url = request.mp3?.coverUrl;
  if (!url) return undefined;
  const file = path.join(request.jobDir, 'cover');
  try {
    await fetchPlanToFile(progressivePlan(url), file, {
      ...request.request, label: request.label, retries: 1, retryDelayMs: deps.retryDelayMs, ...(budget ? { budget } : {}),
    });
    return file;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    if (budget?.overrun()) throw err;
    request.onLog?.(`[${request.label}] no cover for the MP3: ${err instanceof Error ? err.message : String(err)}`);
    return undefined;
  }
}

async function makeFile(
  request: StreamDownloadRequest,
  streams: { video?: string; audio?: string },
  deps: StreamDownloadDeps,
  budget: ByteBudget | undefined,
): Promise<string> {
  const signal = request.request.signal;
  const output = path.join(request.jobDir, `media.${request.output}`);
  if (request.output === 'mp4') {
    await muxStreams('mp4', streams, output, signal, deps.mux);
  } else if (request.output === 'm4a') {
    await muxStreams('m4a', { audio: streams.audio ?? streams.video }, output, signal, deps.mux);
  } else {
    const mp3 = request.mp3 as NonNullable<StreamDownloadRequest['mp3']>;
    const cover = await fetchCover(request, deps, budget);
    await deps.extractMp3(streams.audio ?? streams.video ?? '', output, mp3.bitrateKbps, {
      title: mp3.title, artist: mp3.artist, ...(cover ? { cover } : {}),
    }, signal);
  }
  return output;
}

function complete(request: StreamDownloadRequest, probe: MediaProbe): boolean {
  if (request.output !== 'mp4') return probe.hasAudio;
  return probe.hasVideo && (!request.audio || probe.hasAudio);
}

export async function downloadStreams(request: StreamDownloadRequest, deps: StreamDownloadDeps = defaultDeps): Promise<YtdlpDownloadResult> {
  check(request);
  const total = totalOf(request);
  let downloaded = 0;
  const onBytes = (added: number): void => {
    downloaded += added;
    request.onProgress?.({ downloadedBytes: downloaded, totalBytes: total });
  };
  const budget = request.fetchLimit ? byteBudget(request.fetchLimit) : undefined;
  const sibling = new AbortController();
  const callerSignal = request.request.signal;
  const options = {
    ...request.request, label: request.label, onBytes, retryDelayMs: deps.retryDelayMs,
    signal: callerSignal ? AbortSignal.any([callerSignal, sibling.signal]) : sibling.signal,
    ...(request.concurrency ? { concurrency: request.concurrency } : {}),
    ...(budget ? { budget } : {}),
  };
  const scratch: string[] = [];
  let output: string | null = null;
  try {
    const streams: { video?: string; audio?: string } = {};
    let firstFailure: { error: unknown } | null = null;
    const fetches = (['video', 'audio'] as const).flatMap((kind) => {
      const plan = request[kind];
      if (!plan) return [];
      const file = path.join(request.jobDir, `stream-${kind}`);
      scratch.push(file);
      return [fetchPlanToFile(plan, file, options).then(() => {
        streams[kind] = file;
      }, (err: unknown) => {
        firstFailure ??= { error: err };
        sibling.abort();
      })];
    });
    await Promise.all(fetches);
    if (firstFailure) throw (firstFailure as { error: unknown }).error;
    request.onPostprocess?.();
    scratch.push(path.join(request.jobDir, 'cover'));
    output = await makeFile(request, streams, deps, budget);
    const stat = await fs.stat(output);
    const probe = await deps.probe(output);
    if (!probe) throw new MuxError('could not read the finished file');
    if (!complete(request, probe)) throw new MuxError('incomplete media');
    request.onLog?.(`[${request.label}] put together ${path.basename(output)} (${stat.size} bytes)`);
    return { filePath: output, sizeBytes: stat.size, probe };
  } catch (err) {
    if (output) await fs.rm(output, { force: true }).catch(() => {});
    throw err;
  } finally {
    await Promise.all(scratch.map((file) => fs.rm(file, { force: true }).catch(() => {})));
  }
}
