export const PROGRESS_PREFIX = '[ytdl]';
const POSTPROCESS_TAG = 'pp';

export const YTDLP_CONCURRENT_FRAGMENTS = 4;

export const YTDLP_SAFETY_ARGS: readonly string[] = ['--ignore-config', '--no-plugin-dirs'];

function jsRuntimeArgs(nodePath: string): string[] {
  return ['--no-js-runtimes', '--js-runtimes', `node:${nodePath}`];
}

export function assertYtdlpUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('yt-dlp only takes an https link');
  }
  if (parsed.protocol !== 'https:' || parsed.href !== url) throw new Error('yt-dlp only takes a rebuilt https link');
}

export function mp3Args(bitrateKbps: number): string[] {
  if (!Number.isInteger(bitrateKbps) || bitrateKbps < 32 || bitrateKbps > 320) throw new Error(`invalid MP3 bitrate ${bitrateKbps}`);
  return [
    '-x', '--audio-format', 'mp3', '--audio-quality', `${bitrateKbps}K`,
    '--embed-metadata', '--embed-thumbnail', '--convert-thumbnails', 'jpg',
  ];
}

const COOKIE_OPTIONS: readonly string[] = ['--cookies', '--cookies-from-browser'];

export function checkedSiteArgs(siteArgs: readonly string[]): readonly string[] {
  if (siteArgs.includes('--')) throw new Error('site options must not end the option list');
  if (siteArgs.some((arg) => COOKIE_OPTIONS.includes(arg.split('=')[0]))) throw new Error('site options must not name a cookie source');
  return siteArgs;
}

function cookieArgs(cookieFile: string | undefined): string[] {
  return cookieFile ? ['--cookies', cookieFile] : [];
}

export interface YtdlpDownloadArgsInput {
  url: string;
  siteArgs: readonly string[];
  ffmpegDir: string;
  nodePath: string;
  outputTemplate: string;
  proxy?: string;
  cookieFile?: string;
}

export function ytdlpDownloadArgs(input: YtdlpDownloadArgsInput): string[] {
  assertYtdlpUrl(input.url);
  return [
    ...YTDLP_SAFETY_ARGS,
    '--no-playlist',
    '--no-mtime',
    '--no-part',
    '--concurrent-fragments',
    String(YTDLP_CONCURRENT_FRAGMENTS),
    '--progress',
    '--newline',
    '--progress-template',
    `download:${PROGRESS_PREFIX} %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s`,
    '--progress-template',
    `postprocess:${PROGRESS_PREFIX} ${POSTPROCESS_TAG} %(progress.status)s %(progress.postprocessor)s`,
    ...jsRuntimeArgs(input.nodePath),
    '--ffmpeg-location',
    input.ffmpegDir,
    ...(input.proxy ? ['--proxy', input.proxy] : []),
    ...cookieArgs(input.cookieFile),
    ...checkedSiteArgs(input.siteArgs),
    '-o',
    input.outputTemplate,
    '--print',
    'after_move:filepath',
    '--',
    input.url,
  ];
}

export interface YtdlpJsonArgsInput {
  url: string;
  siteArgs: readonly string[];
  nodePath: string;
  proxy?: string;
  cookieFile?: string;
}

export function ytdlpJsonArgs(input: YtdlpJsonArgsInput): string[] {
  assertYtdlpUrl(input.url);
  return [
    ...YTDLP_SAFETY_ARGS,
    ...jsRuntimeArgs(input.nodePath),
    ...(input.proxy ? ['--proxy', input.proxy] : []),
    ...cookieArgs(input.cookieFile),
    ...checkedSiteArgs(input.siteArgs),
    '--',
    input.url,
  ];
}

export function proxyFromPac(pac: string): string | undefined {
  const first = pac.split(';')[0]?.trim() ?? '';
  const match = /^(PROXY|HTTPS|SOCKS5|SOCKS4|SOCKS)\s+([\w.\-[\]:]+)$/i.exec(first);
  if (!match) return undefined;
  const scheme = { PROXY: 'http', HTTPS: 'https', SOCKS5: 'socks5', SOCKS4: 'socks4', SOCKS: 'socks4' }[match[1].toUpperCase()];
  return scheme ? `${scheme}://${match[2]}` : undefined;
}

export interface YtdlProgressLine {
  downloadedBytes: number;
  totalBytes: number | null;
}

export function isPostprocessStartLine(line: string): boolean {
  return line.trim().startsWith(`${PROGRESS_PREFIX} ${POSTPROCESS_TAG} started `);
}

export function parseProgressLine(line: string): YtdlProgressLine | null {
  const match = /^\[ytdl\] (\S+) (\S+) (\S+)/.exec(line.trim());
  if (!match) return null;
  const num = (text: string): number | null => {
    const n = Number(text);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
  };
  const downloaded = num(match[1]);
  if (downloaded === null) return null;
  return { downloadedBytes: downloaded, totalBytes: num(match[2]) ?? num(match[3]) };
}

export function printedPath(stdout: string): string {
  const lines = stdout.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith(PROGRESS_PREFIX));
  return lines.at(-1) ?? '';
}
