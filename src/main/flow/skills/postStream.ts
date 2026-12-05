import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fetchLimitFor, streamCapBytes } from '../../downloader/fetchLimits';
import { downloadStreams } from '../../downloader/streamDownload';
import { streamFailure } from '../../downloader/streamFailure';
import { hostAllowlist } from '../../downloader/streamFetch';
import { StreamTooLargeError } from '../../downloader/streamTypes';
import { YtdlError } from '../../youtubeDownload/ytdlErrors';
import { formatMegabytes } from '../../../shared/ytdl';
import { FlowUserError } from '../userError';
import { FAILURE_KEYS } from './ytdl';
import type { PostStream } from './xPosts';

export function diskFullError(site: string, detail: string): FlowUserError {
  return new FlowUserError(FAILURE_KEYS.disk, { site }, `Stopped before filling the disk: ${detail}`);
}

export class PostOverLimitError extends Error {
  constructor(limitBytes: number) {
    super(`over ${formatMegabytes(limitBytes)}`);
    this.name = 'PostOverLimitError';
  }
}

function postStreamError(err: unknown, site: string, limitBytes: number | null): unknown {
  const failure = streamFailure(err, site);
  if (failure instanceof StreamTooLargeError) {
    if (failure.disk || limitBytes === null) return diskFullError(site, failure.message);
    return new PostOverLimitError(limitBytes);
  }
  if (!(failure instanceof YtdlError)) return failure;
  return new FlowUserError(FAILURE_KEYS[failure.category], { site }, failure.message);
}

export async function fetchPostStream(stream: PostStream, file: string, limitBytes: number | null, signal: AbortSignal | undefined): Promise<number> {
  const scratch = path.join(path.dirname(file), `.stream-${randomUUID()}`);
  await fs.mkdir(scratch, { recursive: true });
  try {
    const fetchLimit = await fetchLimitFor(scratch, limitBytes === null ? null : streamCapBytes(limitBytes));
    let made: { filePath: string; sizeBytes: number };
    try {
      made = await downloadStreams({
        label: stream.site,
        jobDir: scratch,
        video: stream.video,
        ...(stream.audio ? { audio: stream.audio } : {}),
        output: 'mp4',
        request: { isAllowedHost: hostAllowlist(stream.hosts), ...(signal ? { signal } : {}) },
        ...(fetchLimit ? { fetchLimit } : {}),
      });
    } catch (err) {
      throw postStreamError(err, stream.site, limitBytes);
    }
    if (limitBytes !== null && made.sizeBytes > limitBytes) throw new PostOverLimitError(limitBytes);
    await fs.rename(made.filePath, file);
    return made.sizeBytes;
  } finally {
    await fs.rm(scratch, { recursive: true, force: true }).catch(() => {});
  }
}
