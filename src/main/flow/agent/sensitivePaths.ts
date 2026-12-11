import * as os from 'node:os';
import * as path from 'node:path';
import { SUBTITLE_FLAG_TOKENS, isLanguageTag } from '../../../shared/subtitleTags';
import {
  COMMAND_MARKERS, CONTENT_EXTENSIONS, CREDENTIAL_FILE_PATTERNS, CREDENTIAL_SEGMENTS, POSIX_SYSTEM_EXCEPTIONS,
  SYSTEM_LITERALS, WINDOWS_SYSTEM_PATH, credentialDirs, systemRoots,
} from './sensitivePathTables';

export { CONTENT_EXTENSIONS } from './sensitivePathTables';

const WIN = (): boolean => process.platform === 'win32';

function norm(p: string): string {
  const flat = path.resolve(p).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  if (!WIN()) return flat;
  return flat
    .replace(/^\/\/\?\/(?=[a-z]:)/, '')
    .split('/')
    .map((segment) => segment.replace(/[. ]+$/, '') || segment)
    .join('/');
}

function isUnder(target: string, root: string): boolean {
  return target === root || target.startsWith(`${root}/`);
}

function underAny(target: string, roots: readonly (string | undefined)[]): boolean {
  return roots.some((root) => !!root && isUnder(target, norm(root)));
}

function belowRoot(target: string, roots: readonly string[]): string {
  let best = '';
  for (const root of roots) {
    if (!root) continue;
    const r = norm(root);
    if (isUnder(target, r) && r.length > best.length) best = r;
  }
  return best ? target.slice(best.length) : target;
}

function dotSegment(target: string): string | null {
  for (const segment of target.split('/')) {
    if (segment.length > 1 && segment.startsWith('.') && segment !== '..') return segment;
  }
  return null;
}

const DEVICE_NAME = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$|clock\$)$/;

function windowsNameReason(target: string): string | null {
  if (target.replace(/^[a-z]:/, '').includes(':')) {
    return 'the path names an alternate data stream (a ":" after the drive letter), not an ordinary file. The agent is not allowed to read or write one';
  }
  const base = path.posix.basename(target);
  if (DEVICE_NAME.test(base.split('.')[0].replace(/[ .]+$/, ''))) {
    return `"${base}" is a reserved Windows device name (CON, NUL, COM1, ...), not a file, and opening it can hang. The agent is not allowed to open it`;
  }
  return null;
}

function isSystemLocation(target: string): boolean {
  if (WIN()) return WINDOWS_SYSTEM_PATH.test(target) || underAny(target, systemRoots());
  return underAny(target, systemRoots()) && !underAny(target, POSIX_SYSTEM_EXCEPTIONS);
}

const LIBRARY_SHARED: ReadonlySet<string> = new Set(['mobile documents', 'cloudstorage']);
const MAC_LIBRARY = /(?:^|\/)users\/[^/]+\/library(?:\/([^/]*))?(?:\/|$)/;
const WIN_APPDATA = /(?:^|\/)appdata\/(?:roaming|local|locallow)(?:\/|$)/;
const WIN_LEGACY_APPDATA = /(?:^|\/)(?:application data|local settings)(?:\/|$)/;

function inWideDenyRegion(target: string, appPrivate: readonly string[]): boolean {
  if (underAny(target, [os.tmpdir(), ...appPrivate])) return true;
  if (WIN()) {
    return WIN_APPDATA.test(target) || WIN_LEGACY_APPDATA.test(target)
      || underAny(target, [process.env.APPDATA, process.env.LOCALAPPDATA]);
  }
  const home = norm(os.homedir());
  if (process.platform === 'darwin') {
    const hit = MAC_LIBRARY.exec(target);
    if (hit && !LIBRARY_SHARED.has(hit[1] ?? '')) return true;
    if (isUnder(target, `${home}/library`)) {
      return !LIBRARY_SHARED.has(target.slice(home.length + '/library/'.length).split('/')[0]);
    }
    return false;
  }
  return isUnder(target, `${home}/snap`);
}

function appPrivateReason(target: string, roots: readonly string[], appPrivate: readonly string[]): string | null {
  if (!inWideDenyRegion(target, appPrivate)) return null;
  const exempt = roots.some((root) => {
    if (!root) return false;
    const r = norm(root);
    return isUnder(target, r) && inWideDenyRegion(r, appPrivate);
  });
  if (exempt) return null;
  return 'this is an app data / system-reserved location (AppData, Library, the temp folder or this app\'s own data), where programs keep their settings, caches and saved sign-ins. The agent is not allowed to read or write anything under it';
}

export function sensitivePathReason(
  resolvedAbs: string,
  roots: readonly string[] = [],
  appPrivate: readonly string[] = [],
): string | null {
  const target = norm(resolvedAbs);

  const windowsName = WIN() ? windowsNameReason(target) : null;
  if (windowsName) return windowsName;

  if (isSystemLocation(target)) {
    return 'this is an operating-system location. The agent is not allowed to read or write anywhere under the Windows, Program Files, ProgramData, recovery or other system-reserved directories, on any drive';
  }
  if (underAny(target, credentialDirs())) {
    return 'this folder holds credentials (a browser or OS credential store). The agent is never allowed inside it';
  }
  const sessionStore = target.split('/').find((segment) => CREDENTIAL_SEGMENTS.has(segment));
  if (sessionStore) {
    return `"${sessionStore}" is an app's saved-session store (Telegram's tdata, a browser's Local Storage or IndexedDB), which holds sign-in tokens. The agent is never allowed inside it`;
  }

  const dot = dotSegment(belowRoot(target, roots));
  if (dot) {
    return `"${dot}" starts with a dot, so it is configuration rather than content — and configuration is where credentials live. The agent is not allowed to read or write any dot-prefixed file or folder`;
  }

  const base = path.posix.basename(target);
  if (CREDENTIAL_FILE_PATTERNS.some((re) => re.test(base))) {
    return `"${base}" is a credential file by name. The agent is not allowed to read or write it`;
  }
  return appPrivateReason(target, roots, appPrivate);
}

const DOT_SEGMENT = /(^|[\s"'=/\\])(\.[A-Za-z0-9_][^\s"']*)/g;
const DOT_REASON = 'it names a dot-prefixed file or folder, which is configuration and is where credentials live';
const BARE_EXTENSION = /^\.([A-Za-z0-9_]+)$/;
const DOT_INSIDE = /(?:^|[=\\/])\.[A-Za-z0-9_]/;
const TYPE_PART = /^[a-z0-9_-]+$/;

function namesTaggedType(piece: string): boolean {
  const parts = piece.slice(1).toLowerCase().split('.');
  if (parts.length < 2 || parts.length > 4) return false;
  if (!parts.every((part) => TYPE_PART.test(part))) return false;
  const last = parts[parts.length - 1];
  return CONTENT_EXTENSIONS.has(last) && parts.slice(0, -1).every((part) =>
    CONTENT_EXTENSIONS.has(part) || isLanguageTag(part) || SUBTITLE_FLAG_TOKENS.has(part));
}

function namesOnlyFileTypes(before: string, run: string): boolean {
  if (before === '/' || before === '\\') return false;
  return run.split(/[,;()]/).every((piece) => {
    if (!piece) return true;
    const ext = BARE_EXTENSION.exec(piece)?.[1];
    if (ext) return CONTENT_EXTENSIONS.has(ext.toLowerCase());
    if (piece.startsWith('.') && namesTaggedType(piece)) return true;
    return !piece.startsWith('.') && !DOT_INSIDE.test(piece);
  });
}

function namesDotSegment(command: string): boolean {
  for (const match of command.matchAll(DOT_SEGMENT)) {
    if (!namesOnlyFileTypes(match[1], match[2])) return true;
  }
  return false;
}

export function sensitiveCommandReason(command: string): string | null {
  const reason = namesDotSegment(command)
    ? DOT_REASON
    : [...COMMAND_MARKERS, ...SYSTEM_LITERALS].find(({ re }) => re.test(command))?.reason;
  if (!reason) return null;
  return `refused before it ran: ${reason}. Credential stores and system directories are off limits to this agent. Do not retry it or a variation of it — if the user genuinely wants this, they have to do it themselves.`;
}
