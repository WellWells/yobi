import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { LineError } from './errors';
import { blockedNote } from './lineDownload';
import { decryptE2EEFile } from './lineE2eeFile';
import { ensureOutputDir, errorText, previewFileName, writeMediaFile } from './lineMediaFiles';
import { directMediaUrl, omitEmpty, previewJobs, type MediaSource, type PreviewJob, type PreviewQuery, type PreviewResult } from './lineMediaRows';
import type { NativeSourceFields } from './nativeAccountsContract';
import type { NativeClientEnv, NativeDownloadRequest, NativeDownloadResult } from './nativeContract';
import { adaptMessage } from './nativeMessageAdapt';

const FETCH_PAUSE_MS = 200;

export interface PreviewFetchDeps {
  nativeDownloadFile: (req: NativeDownloadRequest) => Promise<NativeDownloadResult>;
  clientEnv: () => NativeClientEnv;
  exePath: string;
  coreSource?: () => NativeSourceFields;
  pause: (ms: number) => Promise<void>;
}

export interface PreviewDeps {
  dir: string;
  record: (files: string[]) => Promise<void>;
  fetch?: PreviewFetchDeps;
}

interface Run {
  folder: () => Promise<string>;
  saved: string[];
  stop: string;
  calls: number;
}

let tempCounter = 0;

async function savePreview(job: PreviewJob, plain: Buffer, run: Run): Promise<PreviewResult> {
  const written = await writeMediaFile(await run.folder(), previewFileName(job.res.sent_at ?? '', job.res.id, plain), plain);
  if (written.failure) return { ...job.res, status: 'write_failed', note: written.failure };
  run.saved.push(written.path);
  const note = job.ct === 2 ? 'video poster thumbnail (not the full clip)' : '';
  return { ...job.res, status: 'saved', saved_as: written.path, bytes: plain.length, note };
}

async function saveThumbnail(job: PreviewJob, run: Run): Promise<PreviewResult> {
  let blob: Buffer;
  try {
    blob = await readFile(job.thumbPath);
  } catch {
    return { ...job.res, status: 'not_cached', note: 'thumbnail unavailable in the local cache' };
  }
  let plain: Buffer;
  try {
    plain = decryptE2EEFile(job.keyMaterial, blob);
  } catch (err) {
    return { ...job.res, status: 'not_cached', note: `decrypt failed: ${errorText(err)}` };
  }
  return savePreview(job, plain, run);
}

function fetchRequest(job: PreviewJob, f: PreviewFetchDeps, url: string, targetPath: string): NativeDownloadRequest {
  const common = { messageId: job.res.id, clientEnv: f.clientEnv(), targetPath };
  if (job.fetch === 'address') return { sid: '', oid: '', keyMaterialB64: '', tokens: [], ...common, kind: 'url', url };
  return { sid: job.sid, oid: job.oid, keyMaterialB64: job.keyMaterial, tokens: [], ...common, kind: 'preview', ...(f.coreSource?.() ?? {}) };
}

async function fetchPreview(job: PreviewJob, f: PreviewFetchDeps, run: Run): Promise<PreviewResult> {
  const fromLine = job.fetch === 'server';
  const failed = (why: string): PreviewResult => ({
    ...job.res, status: 'not_cached', note: `${fromLine ? 'could not fetch the preview from LINE' : 'could not fetch the preview'}: ${why}`,
  });
  const direct = directMediaUrl(job.address);
  if (!fromLine && !direct.url) return failed(direct.why);
  if (run.stop) return failed(run.stop);
  if (run.calls > 0) await f.pause(FETCH_PAUSE_MS);
  run.calls++;
  const targetPath = join(await run.folder(), `.yobi-pv-${process.pid}-${tempCounter++}.part`);
  const dropTemp = (): Promise<void> => rm(targetPath, { force: true }).catch(() => undefined);
  let res: NativeDownloadResult;
  try {
    res = await f.nativeDownloadFile(fetchRequest(job, f, direct.url, targetPath));
  } catch (err) {
    await dropTemp();
    if (err instanceof LineError && (err.code === 'NATIVE_CORE_UNAVAILABLE' || err.code === 'UNSUPPORTED_PLATFORM')) run.stop = errorText(err);
    return failed(errorText(err));
  }
  if (res.status !== 'downloaded') {
    await dropTemp();
    if (res.status === 'blocked') run.stop = blockedNote(f.exePath);
    return failed(run.stop || adaptMessage(res.reason || res.status));
  }
  let plain: Buffer;
  try {
    plain = await readFile(targetPath);
  } catch (err) {
    return failed(errorText(err));
  } finally {
    await dropTemp();
  }
  return savePreview(job, plain, run);
}

export async function runPreview(src: MediaSource, q: PreviewQuery, deps: PreviewDeps): Promise<PreviewResult[]> {
  const f = deps.fetch;
  const jobs = previewJobs(src, q, { address: f !== undefined, server: f?.coreSource?.().source === 'native' });
  let dir: string | null = null;
  const run: Run = { folder: async () => (dir ??= await ensureOutputDir(deps.dir)), saved: [], stop: '', calls: 0 };
  const out: PreviewResult[] = [];
  for (const job of jobs) {
    let res = job.res;
    if (job.fetch === 'cache') res = await saveThumbnail(job, run);
    else if (job.fetch && f) res = await fetchPreview(job, f, run);
    out.push(omitEmpty(res));
  }
  if (run.saved.length > 0) await deps.record(run.saved).catch(() => undefined);
  return out;
}
