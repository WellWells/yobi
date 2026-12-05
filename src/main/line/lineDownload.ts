import { open, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { NativeSourceFields } from './nativeAccountsContract';
import type { NativeClientEnv } from './nativeContract';
import { LineError } from './errors';
import { downloadFileName, ensureOutputDir, errorText, placeDownload } from './lineMediaFiles';
import { downloadJobs, omitEmpty, type DownloadJob, type DownloadQuery, type DownloadResult, type MediaSource } from './lineMediaRows';
import type { NativeDownloadRequest, NativeDownloadResult } from './nativeContract';
import { adaptMessage } from './nativeMessageAdapt';

const MAX_TOKEN_TRIES = 12;
const OBS_PAUSE_MS = 200;
const MAX_BODY_BYTES = 256 * 1024 * 1024;
const NET_BLOCKED = 'connection blocked: ';

export interface DownloadDeps {
  tokens: () => Promise<string[]>;
  nativeDownloadFile: (req: NativeDownloadRequest) => Promise<NativeDownloadResult>;
  clientEnv: () => NativeClientEnv;
  now: () => number;
  pause: (ms: number) => Promise<void>;
  dir: string;
  record: (files: string[]) => Promise<void>;
  exePath: string;
  maxBytes?: number;
  coreSource?: () => NativeSourceFields;
  fileName?: (res: DownloadResult) => string;
}

export function firewallHint(exePath: string): string {
  return `Windows blocked the connection before it was made: a firewall or security program (such as Bitdefender or Windows Defender Firewall) does not allow ${exePath} (the program Yobi runs as) to connect. Allow that program in the firewall (rules follow the program's path), then retry; this is not a LINE sign-in problem`;
}

export function blockedNote(exePath: string): string {
  return `${NET_BLOCKED}${firewallHint(exePath)}`;
}

class RunState {
  rejected = '';
  blocked = '';
  accepted = false;
  calls = 0;
  constructor(
    readonly deps: DownloadDeps,
    readonly env: NativeClientEnv,
    public tokens: string[],
    readonly source: NativeSourceFields = {},
  ) {}
}

let tempCounter = 0;

async function readHead(path: string): Promise<Buffer> {
  const fh = await open(path, 'r');
  try {
    const buf = Buffer.alloc(16);
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

function downloadRequest(state: RunState, job: DownloadJob, candidates: string[], targetPath: string): NativeDownloadRequest {
  const common = { messageId: job.res.id, clientEnv: state.env, targetPath, maxBytes: state.deps.maxBytes ?? MAX_BODY_BYTES };
  if (job.fetch === 'url') return { sid: '', oid: '', keyMaterialB64: '', tokens: [], ...common, kind: 'url', url: job.url };
  const where = job.fetch === 'open_chat' ? { kind: 'open_chat' as const } : {};
  return { sid: job.sid, oid: job.oid, keyMaterialB64: job.keyMaterial, tokens: candidates, ...common, ...where, ...state.source };
}

async function fetchJob(state: RunState, job: DownloadJob, dir: string, saved: string[]): Promise<DownloadResult> {
  const direct = job.fetch === 'url';
  if (state.blocked || (state.rejected && !direct)) return { ...job.res, status: 'http_error', note: `skipped: ${state.blocked || state.rejected}` };
  const { deps } = state;
  const candidates = state.tokens.slice(0, MAX_TOKEN_TRIES);
  if (!direct && candidates.length === 0 && state.source.source !== 'native') {
    state.rejected = 'no access token candidates (tried 0 token candidates)';
    return { ...job.res, status: 'http_error', note: state.rejected };
  }
  if (state.calls > 0) await deps.pause(OBS_PAUSE_MS);
  state.calls++;
  const targetPath = join(dir, `.yobi-dl-${process.pid}-${tempCounter++}.part`);
  const dropTemp = (): Promise<void> => rm(targetPath, { force: true }).catch(() => undefined);
  let res: NativeDownloadResult;
  try {
    res = await deps.nativeDownloadFile(downloadRequest(state, job, candidates, targetPath));
  } catch (err) {
    await dropTemp();
    if (err instanceof LineError && (err.code === 'NATIVE_CORE_UNAVAILABLE' || err.code === 'UNSUPPORTED_PLATFORM')) {
      state.blocked = errorText(err);
      return { ...job.res, status: 'http_error', note: state.blocked };
    }
    return { ...job.res, status: 'http_error', note: `network error: ${errorText(err)}` };
  }
  const idx = res.acceptedTokenIndex;
  if (idx >= 0 && idx < candidates.length) {
    state.accepted = true;
    state.tokens = [candidates[idx]];
  }
  switch (res.status) {
    case 'downloaded':
      break;
    case 'blocked':
      await dropTemp();
      state.blocked = blockedNote(deps.exePath);
      return { ...job.res, status: 'http_error', note: state.blocked };
    case 'auth': {
      await dropTemp();
      if (state.accepted || direct) return { ...job.res, status: 'http_error', note: res.reason };
      state.rejected = `${res.reason || 'no access token candidates'} (tried ${candidates.length} token candidates)`;
      return { ...job.res, status: 'http_error', note: state.rejected };
    }
    case 'decrypt_failed':
      await dropTemp();
      return { ...job.res, status: 'decrypt_failed', note: res.reason };
    case 'http_error':
    case 'no_body':
    default:
      await dropTemp();
      return { ...job.res, status: 'http_error', note: adaptMessage(res.reason) || `unexpected native status: ${String(res.status)}` };
  }
  try {
    const name = deps.fileName?.(job.res) ?? downloadFileName(job.res.sent_at ?? '', job.res.id, job.res.filename ?? '', await readHead(targetPath));
    const finalPath = await placeDownload(targetPath, join(dirname(targetPath), name));
    saved.push(finalPath);
    return { ...job.res, status: 'downloaded', saved_as: finalPath, bytes: res.bytes };
  } catch (err) {
    await dropTemp();
    return { ...job.res, status: 'write_failed', note: `write failed: ${errorText(err)}` };
  }
}

export async function runDownload(src: MediaSource, q: DownloadQuery, deps: DownloadDeps): Promise<DownloadResult[]> {
  const jobs = downloadJobs(src, q, deps.now());
  if (!jobs.some((job) => job.fetch)) return jobs.map((job) => omitEmpty(job.res));
  const source = deps.coreSource?.() ?? {};
  const toServer = jobs.some((job) => job.fetch === 'object' || job.fetch === 'open_chat');
  const tokens = source.source === 'native' || !toServer ? [] : await deps.tokens();
  const dir = await ensureOutputDir(deps.dir);
  const state = new RunState(deps, deps.clientEnv(), tokens, source);
  const out: DownloadResult[] = [];
  const saved: string[] = [];
  for (const job of jobs) {
    out.push(omitEmpty(job.fetch ? await fetchJob(state, job, dir, saved) : job.res));
  }
  if (saved.length > 0) await deps.record(saved).catch(() => undefined);
  return out;
}
