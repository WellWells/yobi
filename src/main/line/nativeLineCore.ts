import * as path from 'node:path';

import { isLineError, LineError } from './errors';
import type { NativeCall } from './nativeAccountsContract';
import { isTimelineWrite, NATIVE_CORE_UNAVAILABLE, NATIVE_CORE_UNAVAILABLE_TEXT, NATIVE_CORE_VERSION } from './nativeContract';
import type {
  NativeTimelineReply,
  NativeTimelineRequest,
  NativeActionRequest,
  NativeActionResult,
  NativeDownloadRequest,
  NativeDownloadResult,
  NativeKeysRequest,
  NativeKeysResult,
  NativeSendFileRequest,
  NativeSendRequest,
  NativeSendResult,
  NativeSquareRequest,
  NativeSquareResult,
  NativeTokensResult,
} from './nativeContract';

interface NativeCore {
  version(): string;
  send(reqJson: string): Promise<string>;
  sendFile(reqJson: string): Promise<string>;
  downloadFile(reqJson: string): Promise<string>;
  scanTokens(reqJson: string): Promise<string>;
  sendKeys(reqJson: string): Promise<string>;
  squareFetch(reqJson: string): Promise<string>;
  action(reqJson: string): Promise<string>;
  timeline(reqJson: string): Promise<string>;
  call(name: NativeCall, reqJson: string, write: boolean): Promise<string>;
}

type AsyncFn = { async: (...args: unknown[]) => void } & ((...args: unknown[]) => unknown);

const GET_MODULE_HANDLE_EX_FLAG_PIN = 0x1;
const RTLD_NOW = 0x2;
const RTLD_NODELETE = 0x80;

function coreFileName(): string {
  return process.platform === 'darwin' ? 'line.dylib' : 'line.dll';
}

const unavailable = (why: string): LineError =>
  new LineError(NATIVE_CORE_UNAVAILABLE, `${NATIVE_CORE_UNAVAILABLE_TEXT}: ${why}`);

export function resolveDllPath(): string {
  const fromEnv = process.env.YOBI_LINE_CORE_DLL;
  if (fromEnv) return fromEnv;
  const proc = process as NodeJS.Process & { resourcesPath?: string; defaultApp?: boolean };
  if (proc.defaultApp) return path.join(__dirname, '..', '..', 'build-native', coreFileName());
  if (proc.resourcesPath) return path.join(proc.resourcesPath, coreFileName());
  throw unavailable('no DLL path could be resolved');
}

type Koffi = typeof import('koffi').default;

function pinLibrary(koffi: Koffi, dllPath: string): boolean {
  if (process.platform === 'darwin') {
    const dlopen = koffi.load('libSystem.B.dylib').func('void *dlopen(const char *, int)');
    return Boolean(dlopen(dllPath, RTLD_NOW | RTLD_NODELETE));
  }
  const getModuleHandleEx = koffi
    .load('kernel32.dll')
    .func('int __stdcall GetModuleHandleExW(uint32_t, const char16_t *, _Out_ void **)');
  return Boolean(getModuleHandleEx(GET_MODULE_HANDLE_EX_FLAG_PIN, dllPath, [null]));
}

export async function loadNativeCore(explicitPath?: string): Promise<NativeCore> {
  if (process.platform !== 'win32' && process.platform !== 'darwin') {
    throw new LineError('UNSUPPORTED_PLATFORM', 'Sending LINE messages is only available on Windows and macOS.');
  }
  try {
    const koffi = (await import('koffi')).default;
    const dllPath = explicitPath ?? resolveDllPath();
    const lib = koffi.load(dllPath);
    if (!pinLibrary(koffi, dllPath)) throw unavailable('could not pin the native library');
    const versionFn = lib.func('void* line_core_version()');
    const freeFn = lib.func('void line_free(void*)');

    const take = (ptr: unknown, fail: (why: string) => LineError): string => {
      if (!ptr) throw fail('native call returned null');
      try {
        return koffi.decode(ptr, 'char', -1) as string;
      } finally {
        freeFn(ptr);
      }
    };
    const version = take(versionFn(), unavailable);
    if (version !== NATIVE_CORE_VERSION) throw unavailable(`this core is ${version}, this app needs ${NATIVE_CORE_VERSION}`);
    const sendFn = lib.func('void* line_send(const char*)') as unknown as AsyncFn;
    const sendFileFn = lib.func('void* line_send_file(const char*)') as unknown as AsyncFn;
    const downloadFn = lib.func('void* line_download_file(const char*)') as unknown as AsyncFn;
    const scanFn = lib.func('void* line_scan_tokens(const char*)') as unknown as AsyncFn;
    const keysFn = lib.func('void* line_send_keys(const char*)') as unknown as AsyncFn;
    const squareFn = lib.func('void* line_square_fetch(const char*)') as unknown as AsyncFn;
    const actionFn = lib.func('void* line_action(const char*)') as unknown as AsyncFn;
    const timelineFn = lib.func('void* line_timeline(const char*)') as unknown as AsyncFn;
    const accountFns: Record<NativeCall, AsyncFn> = {
      login: lib.func('void* line_login(const char*)') as unknown as AsyncFn,
      accounts: lib.func('void* line_accounts(const char*)') as unknown as AsyncFn,
      sync: lib.func('void* line_sync(const char*)') as unknown as AsyncFn,
      follow: lib.func('void* line_follow(const char*)') as unknown as AsyncFn,
      history: lib.func('void* line_history(const char*)') as unknown as AsyncFn,
      poll: lib.func('void* line_poll(const char*)') as unknown as AsyncFn,
      command: lib.func('void* line_command(const char*)') as unknown as AsyncFn,
    };

    const sendFailed = (why: string): LineError => new LineError('SEND_FAILED', `Native send call failed: ${why}`);
    const callAsync = (fn: AsyncFn, reqJson: string, fail: (why: string) => LineError = sendFailed): Promise<string> =>
      new Promise((resolve, reject) => {
        fn.async(reqJson, (err: unknown, ptr: unknown) => {
          if (err) return reject(fail(String(err)));
          try {
            resolve(take(ptr, fail));
          } catch (e) {
            reject(e);
          }
        });
      });

    return {
      version: () => version,
      send: (j) => callAsync(sendFn, j),
      sendFile: (j) => callAsync(sendFileFn, j),
      downloadFile: (j) => callAsync(downloadFn, j),
      scanTokens: (j) => callAsync(scanFn, j, unavailable),
      sendKeys: (j) => callAsync(keysFn, j, unavailable),
      squareFetch: (j) => callAsync(squareFn, j, unavailable),
      action: (j) => callAsync(actionFn, j),
      timeline: (j) => callAsync(timelineFn, j),
      call: (name, j, write) =>
        callAsync(accountFns[name], j, (why) =>
          write ? new LineError('SEND_UNCERTAIN', `the outcome is unknown: native ${name} call failed (${why})`) : unavailable(`native ${name} call failed (${why})`),
        ),
    };
  } catch (err) {
    if (err instanceof LineError) throw err;
    throw unavailable('failed to load the native library');
  }
}

let cached: Promise<NativeCore> | undefined;
function core(): Promise<NativeCore> {
  cached ??= loadNativeCore().catch((err) => {
    cached = undefined;
    throw err;
  });
  return cached;
}

export async function nativeCoreVersion(): Promise<string> {
  return (await core()).version();
}

export async function nativeCoreProblem(): Promise<string> {
  try {
    await core();
    return '';
  } catch (err) {
    return isLineError(err) ? err.code : NATIVE_CORE_UNAVAILABLE;
  }
}

function parseReply<T>(raw: string, what: string): T {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') return parsed as T;
  } catch {
  }
  throw unavailable(`native ${what} returned malformed output (${raw.length} bytes, redacted)`);
}

export async function callNativeCore(name: NativeCall, reqJson: string, opts: { write: boolean }): Promise<string> {
  return (await core()).call(name, reqJson, opts.write);
}

export async function nativeSendKeys(req: NativeKeysRequest): Promise<NativeKeysResult> {
  return parseReply(await (await core()).sendKeys(JSON.stringify(req)), 'key pick');
}

export async function nativeSquareFetch(req: NativeSquareRequest): Promise<NativeSquareResult> {
  return parseReply(await (await core()).squareFetch(JSON.stringify(req)), 'server read');
}

export async function nativeAction(req: NativeActionRequest): Promise<NativeActionResult> {
  return parseReply(await (await core()).action(JSON.stringify(req)), 'action');
}

export function parseTimelineReply(raw: string, op: string, write: boolean): NativeTimelineReply {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as NativeTimelineReply;
  } catch {
  }
  const why = `native ${op} returned malformed output (${raw.length} bytes, redacted)`;
  throw write ? new LineError('SEND_UNCERTAIN', `the outcome is unknown: ${why}`) : unavailable(why);
}

export async function nativeTimeline(req: NativeTimelineRequest): Promise<NativeTimelineReply> {
  const loaded = await core();
  const write = isTimelineWrite(req.op) && req.params.dryRun !== true;
  let raw: string;
  try {
    raw = await loaded.timeline(JSON.stringify(req));
  } catch (err) {
    if (!write) throw err;
    throw new LineError('SEND_UNCERTAIN', `the outcome is unknown: native ${req.op} call failed (${err instanceof Error ? err.message : String(err)})`);
  }
  return parseTimelineReply(raw, req.op, write);
}

function parseResult(raw: string): NativeSendResult {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') return parsed as NativeSendResult;
  } catch {
  }
  throw new LineError('SEND_FAILED', `Native send core returned malformed output: ${raw.slice(0, 200)}`);
}

export async function nativeSend(req: NativeSendRequest): Promise<NativeSendResult> {
  return parseResult(await (await core()).send(JSON.stringify(req)));
}

export async function nativeSendFile(req: NativeSendFileRequest): Promise<NativeSendResult> {
  return parseResult(await (await core()).sendFile(JSON.stringify(req)));
}

export async function nativeScanTokens(): Promise<string[]> {
  const raw = await (await core()).scanTokens('{}');
  let parsed: NativeTokensResult;
  try {
    const obj: unknown = JSON.parse(raw);
    if (!obj || typeof obj !== 'object') throw new Error('not an object');
    parsed = obj as NativeTokensResult;
  } catch {
    throw unavailable(`native token scan returned malformed JSON (${raw.length} bytes, redacted)`);
  }
  if (parsed.code) throw new LineError(parsed.code as LineError['code'], parsed.reason || parsed.code);
  return parsed.tokens ?? [];
}

export async function nativeDownloadFile(req: NativeDownloadRequest): Promise<NativeDownloadResult> {
  const raw = await (await core()).downloadFile(JSON.stringify(req));
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') return parsed as NativeDownloadResult;
  } catch {
  }
  throw new LineError('SEND_FAILED', `Native download core returned malformed output: ${raw.slice(0, 200)}`);
}
