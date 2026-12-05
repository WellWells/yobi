import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import {
  OPTION_NAME, TRUSTED_OPTIONS_MAX, mergedOptions, sameTrustedCommand, trustedCommandCovers, trustedProgramName,
} from '../../../shared/trustedCommands';
import type { TrustedCommand } from '../../../shared/trustedCommands';
import { isWithinRoots, isWithinRootsReal } from './agentSandbox';
import { envValue, resolveProgram } from './programPath';

export type TrustKey = Pick<TrustedCommand, 'program' | 'verb' | 'options'>;

export interface TrustedCall {
  file: string;
  args: string[];
}

export interface ShellTrust {
  calls: TrustedCall[];
  keys: TrustKey[];
  oneTimeAction?: string;
}

export interface TrustContext {
  cwd: string;
  readRoots: readonly string[];
  writeRoots: readonly string[];
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
}

const CMD_NEVER = /[%!^\r\n]/;
const CMD_OPERATORS = new Set(['&', '|', '<', '>', '(', ')']);
const SH_NEVER = /[$`\\\r\n]/;
const SH_OPERATORS = new Set([';', '&', '|', '<', '>', '(', ')', '{', '}', '*', '?', '[', ']', '~', '#', '!', '^']);

export function splitPlainCommand(command: string, platform: NodeJS.Platform): string[][] | null {
  const windows = platform === 'win32';
  if ((windows ? CMD_NEVER : SH_NEVER).test(command)) return null;
  if (windows && (/\\"/.test(command) || /\S""|""\S/.test(command))) return null;
  const operators = windows ? CMD_OPERATORS : SH_OPERATORS;
  const segments: string[][] = [];
  let words: string[] = [];
  let word = '';
  let inWord = false;
  let quote: string | null = null;
  const endWord = (): void => {
    if (inWord) words.push(word);
    word = '';
    inWord = false;
  };
  const endSegment = (): boolean => {
    endWord();
    if (words.length === 0) return false;
    segments.push(words);
    words = [];
    return true;
  };
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    if (quote) {
      if (ch === quote) quote = null;
      else word += ch;
      continue;
    }
    if (ch === '"' || (!windows && ch === "'")) {
      quote = ch;
      inWord = true;
      continue;
    }
    if (ch === ' ' || ch === '\t') {
      endWord();
      continue;
    }
    if (ch === '&' && command[i + 1] === '&') {
      if (!endSegment()) return null;
      i += 1;
      continue;
    }
    if (operators.has(ch)) return null;
    if (!windows && ch === '=' && !inWord) return null;
    word += ch;
    inWord = true;
  }
  if (quote) return null;
  return endSegment() ? segments : null;
}

const PS_NEVER = /[$`\r\n–—―‘-„]|[^\S \t]/;
const PS_OPERATORS = new Set([';', '|', '&', '<', '>', '(', ')', '{', '}', ',']);
const PS_WORD_START = new Set(['@', '#', '[']);

const PS_OWN_NAMES: ReadonlySet<string> = new Set([
  'ac', 'asnp', 'cat', 'cd', 'chdir', 'clc', 'clear', 'clhy', 'cli', 'clp', 'cls', 'clv', 'cnsn', 'compare', 'copy', 'cp',
  'cpi', 'cpp', 'curl', 'cvpa', 'dbp', 'del', 'diff', 'dir', 'dnsn', 'ebp', 'echo', 'epal', 'epcsv', 'epsn', 'erase', 'etsn',
  'exsn', 'fc', 'fhx', 'fl', 'foreach', 'ft', 'fw', 'gal', 'gbp', 'gc', 'gcb', 'gci', 'gcm', 'gcs', 'gdr', 'ghy', 'gi',
  'gin', 'gjb', 'gl', 'gm', 'gmo', 'gp', 'gps', 'gpv', 'group', 'gsn', 'gsnp', 'gsv', 'gtz', 'gu', 'gv', 'gwmi', 'h',
  'help', 'history', 'icm', 'iex', 'ihy', 'ii', 'ipal', 'ipcsv', 'ipmo', 'ipsn', 'irm', 'ise', 'iwmi', 'iwr', 'kill', 'lp',
  'ls', 'man', 'md', 'measure', 'mi', 'mkdir', 'more', 'mount', 'move', 'mp', 'mv', 'nal', 'ndr', 'ni', 'nmo', 'npssc',
  'nsn', 'nv', 'ogv', 'oh', 'oss', 'pause', 'popd', 'prompt', 'ps', 'pushd', 'pwd', 'r', 'rbp', 'rcjb', 'rcsn', 'rd',
  'rdr', 'ren', 'ri', 'rjb', 'rm', 'rmdir', 'rmo', 'rni', 'rnp', 'rp', 'rsn', 'rsnp', 'rujb', 'rv', 'rvpa', 'rwmi',
  'sajb', 'sal', 'saps', 'sasv', 'sbp', 'sc', 'scb', 'select', 'set', 'shcm', 'si', 'sl', 'sleep', 'sls', 'sort', 'sp',
  'spjb', 'spps', 'spsv', 'start', 'stz', 'sujb', 'sv', 'swmi', 'tee', 'trcm', 'type', 'wget', 'where', 'wjb', 'write',
]);

export function splitPlainPowerShell(command: string): string[][] | null {
  if (PS_NEVER.test(command)) return null;
  const words: string[] = [];
  let word = '';
  let inWord = false;
  let quoted = false;
  let quote: string | null = null;
  const endWord = (): boolean => {
    if (inWord) {
      if (word.includes('"') || (quoted && word === '') || word === '--%') return false;
      if (!quoted && word.startsWith('-') && word.includes('.')) return false;
      if (/[ \t]/.test(word) && word.endsWith('\\')) return false;
      words.push(word);
    }
    word = '';
    inWord = false;
    quoted = false;
    return true;
  };
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    if (quote) {
      if (ch === quote && command[i + 1] === quote) {
        word += ch;
        i += 1;
      } else if (ch === quote) {
        quote = null;
      } else {
        word += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      inWord = true;
      quoted = true;
      continue;
    }
    if (ch === ' ' || ch === '\t') {
      if (!endWord()) return null;
      continue;
    }
    if (PS_OPERATORS.has(ch)) return null;
    if (!inWord && PS_WORD_START.has(ch)) return null;
    word += ch;
    inWord = true;
  }
  if (quote || !endWord() || words.length === 0) return null;
  if (PS_OWN_NAMES.has(trustedProgramName(words[0]).toLowerCase())) return null;
  return [words];
}

function isPowerShell(interpreter: string): boolean {
  return /^powershell(\.exe)?$/i.test(interpreter);
}

export function splitPlainCommandFor(command: string, interpreter: string, platform: NodeJS.Platform): string[][] | null {
  if (platform === 'win32' && isPowerShell(interpreter)) return splitPlainPowerShell(command);
  if (platform === 'win32' && !/^cmd(\.exe)?$/i.test(interpreter)) return null;
  return splitPlainCommand(command, platform);
}

const VERB = /^[a-z][a-z0-9-]{0,31}$/i;

export function verbOf(args: readonly string[]): string {
  const first = args[0] ?? '';
  return VERB.test(first) ? first.toLowerCase() : '';
}

const WINDOWS_SWITCH = /^\/[A-Za-z?][A-Za-z0-9_-]*(?:[:=]|$)/;

export function optionsOf(args: readonly string[], windows: boolean): string[] | null {
  const names: string[] = [];
  for (const arg of args) {
    let name: string | undefined;
    if (arg.startsWith('-') && arg !== '-' && !/^-\d/.test(arg)) name = arg.split('=')[0];
    else if (windows && WINDOWS_SWITCH.test(arg)) name = arg.split(/[:=]/)[0];
    if (name === undefined) continue;
    if (!OPTION_NAME.test(name)) return null;
    if (!names.includes(name)) names.push(name);
  }
  return names.length > TRUSTED_OPTIONS_MAX ? null : names;
}

const RUNNABLE_FILE = /\.(?:exe|com|bat|cmd|ps1|psm1|vbs|vbe|js|jse|mjs|cjs|wsf|wsh|hta|msi|scr|cpl|lnk|py|pyw|rb|pl|php|sh|bash|zsh|lua|jar|tcl)$/i;

function namesRunnable(args: readonly string[]): boolean {
  return args.slice(verbOf(args) ? 1 : 0).some((arg) => arg.split(/[=:,]/).some((raw) => {
    const piece = raw.trim();
    return RUNNABLE_FILE.test(piece) || NEVER_TRUSTED.has(trustedProgramName(piece).toLowerCase());
  }));
}

const NEVER_TRUSTED: ReadonlySet<string> = new Set([
  'cmd', 'command', 'powershell', 'powershell_ise', 'pwsh', 'bash', 'sh', 'zsh', 'fish', 'dash', 'ksh', 'csh', 'tcsh',
  'nu', 'wsl', 'wt', 'conhost', 'busybox',
  'python', 'python3', 'pythonw', 'py', 'pyw', 'node', 'nodejs', 'deno', 'bun', 'bunx', 'ruby', 'irb', 'perl', 'php',
  'lua', 'luajit', 'java', 'javaw', 'jshell', 'dotnet', 'rscript', 'julia', 'tclsh', 'wish', 'osascript', 'wscript',
  'cscript', 'mshta', 'awk', 'gawk', 'sed',
  'npm', 'npx', 'pnpm', 'pnpx', 'yarn', 'pip', 'pip3', 'pipx', 'uv', 'uvx', 'gem', 'cargo', 'go', 'make', 'cmake',
  'gradle', 'mvn', 'conda', 'mamba', 'winget', 'choco', 'scoop', 'brew', 'apt', 'apt-get', 'dnf', 'yum',
  'start', 'open', 'xdg-open', 'explorer', 'runas', 'sudo', 'doas', 'su', 'env', 'xargs', 'nohup', 'timeout', 'nice',
  'watch', 'time', 'rundll32', 'regsvr32', 'msiexec', 'schtasks', 'at', 'crontab', 'launchctl', 'systemctl', 'sc',
  'reg', 'wmic', 'forfiles', 'find', 'code', 'cursor', 'electron', 'docker', 'podman', 'kubectl', 'ssh', 'git', 'gh',
  'curl', 'wget', 'scp', 'sftp', 'rsync', 'ftp', 'tftp', 'telnet', 'nc', 'ncat', 'netcat', 'socat', 'certutil',
  'bitsadmin',
  'claude', 'codex', 'gemini', 'aider', 'yobi',
  'rg', 'fd', 'fdfind', 'tar', 'bsdtar', 'zip', 'vim', 'vi', 'nvim', 'gvim', 'emacs', 'nano', 'less', 'sqlite3',
  'psql', 'mysql', 'gdb', 'lldb', 'strace', 'ltrace', 'parallel', 'expect', 'tmux', 'screen', 'msbuild', 'ninja',
  'bazel',
]);

const ONE_TIME_ACTIONS: ReadonlySet<string> = new Set([
  'rm', 'rmdir', 'del', 'delete', 'remove', 'erase', 'wipe', 'purge', 'destroy', 'drop', 'prune', 'clean',
  'clear', 'truncate', 'unlink', 'shred', 'format', 'overwrite', 'reset', 'revoke', 'kill', 'terminate', 'force',
  'send', 'unsend', 'recall', 'post', 'publish', 'push', 'reply', 'forward', 'share', 'upload', 'mail',
  'invite', 'broadcast', 'react',
  'install', 'uninstall', 'reinstall', 'upgrade', 'update',
]);

function actionWords(args: readonly string[]): string[] {
  const isWord = (arg: string): boolean => VERB.test(arg);
  const leading = args.slice(0, 2);
  return leading.every(isWord) ? leading : args.filter(isWord);
}

export function oneTimeActionOf(args: readonly string[], options: readonly string[]): string | null {
  for (const word of [...actionWords(args), ...options]) {
    const parts = word.replace(/^[-/]+/, '').toLowerCase().split(/[-_]/);
    if (parts.some((part) => ONE_TIME_ACTIONS.has(part))) return word;
  }
  return null;
}

const POSIX_SYSTEM_DIRS = ['/bin', '/sbin', '/usr/bin', '/usr/sbin', '/usr/libexec', '/usr/lib', '/System'];

export { resolveProgram };

async function isRefusedProgram(file: string, ctx: TrustContext, platform: NodeJS.Platform, env: NodeJS.ProcessEnv): Promise<boolean> {
  const real = await fs.realpath(file).catch(() => file);
  const systemDirs = platform === 'win32'
    ? [envValue(env, 'SYSTEMROOT') ?? envValue(env, 'WINDIR') ?? 'C:\\Windows']
    : POSIX_SYSTEM_DIRS;
  return [file, real].some((candidate) => NEVER_TRUSTED.has(trustedProgramName(candidate).toLowerCase())
    || isWithinRoots(candidate, systemDirs)
    || isWithinRoots(candidate, [...ctx.writeRoots]));
}

const DRIVE_PATH = /[A-Za-z]:[\\/]/g;

function absolutePathsIn(arg: string, cwd: string, windows: boolean): string[] | null {
  const values = arg.includes('=') ? [arg, arg.slice(arg.indexOf('=') + 1)] : [arg];
  const found: string[] = [];
  for (const value of values) {
    if (windows) {
      if (/^[\\/]{2}/.test(value) || /^[A-Za-z]:(?![\\/])/.test(value)) return null;
      if (/^\\/.test(value) || /^\/[^/\\]*[\\/]/.test(value)) found.push(path.win32.resolve(cwd, value));
    } else {
      if (value.startsWith('~')) return null;
      if (value.startsWith('/')) found.push(value);
    }
  }
  if (windows) {
    for (const match of arg.matchAll(DRIVE_PATH)) found.push(arg.slice(match.index));
  } else {
    for (let i = 1; i < arg.length; i += 1) {
      if (arg[i] === '/' && ':,'.includes(arg[i - 1])) found.push(arg.slice(i));
    }
  }
  return found;
}

async function argsConfined(args: readonly string[], ctx: TrustContext, windows: boolean): Promise<boolean> {
  for (const arg of args) {
    if (arg.includes('://')) return false;
    if (/(^|[\\/=:,;])\.\.([\\/]|$)/.test(arg)) return false;
    const paths = absolutePathsIn(arg, ctx.cwd, windows);
    if (!paths) return false;
    for (const target of paths) {
      if (!(await isWithinRootsReal(target, ctx.readRoots))) return false;
    }
  }
  return true;
}

export async function shellTrustFor(command: string, interpreter: string, ctx: TrustContext): Promise<ShellTrust | null> {
  const platform = ctx.platform ?? process.platform;
  const env = ctx.env ?? process.env;
  const segments = splitPlainCommandFor(command, interpreter, platform);
  if (!segments) return null;
  const calls: TrustedCall[] = [];
  const keys: TrustKey[] = [];
  let oneTimeAction: string | null = null;
  for (const [program, ...args] of segments) {
    const file = await resolveProgram(program, ctx.cwd, platform, env);
    if (!file || await isRefusedProgram(file, ctx, platform, env)) return null;
    const options = optionsOf(args, platform === 'win32');
    if (!options || namesRunnable(args)) return null;
    if (!(await argsConfined(args, ctx, platform === 'win32'))) return null;
    calls.push({ file, args });
    oneTimeAction ??= oneTimeActionOf(args, options);
    const key: TrustKey = { program: file, verb: verbOf(args), options };
    const same = keys.find((existing) => sameTrustedCommand(existing, key, platform));
    if (same) same.options = mergedOptions(same.options, options);
    else keys.push(key);
  }
  return oneTimeAction ? { calls, keys: [], oneTimeAction } : { calls, keys };
}

export function isTrustedBy(trust: ShellTrust, list: readonly TrustKey[], platform: NodeJS.Platform = process.platform): boolean {
  if (trust.keys.length === 0) return false;
  return trust.keys.every((key) => list.some((entry) => trustedCommandCovers(entry, key, platform)));
}

const FILE_NAME = /\.[A-Za-z][A-Za-z0-9]{0,7}$/;
const FILES_SHOWN = 5;

export interface PlainCommandFacts {
  programs: string[];
  verbs: string[];
  files: string[];
}

export function plainCommandFacts(segments: readonly (readonly string[])[]): PlainCommandFacts {
  const programs: string[] = [];
  const verbs: string[] = [];
  const files: string[] = [];
  const add = (list: string[], value: string): void => {
    if (value && !list.includes(value)) list.push(value);
  };
  for (const [program, ...args] of segments) {
    add(programs, trustedProgramName(program ?? ''));
    add(verbs, verbOf(args));
    for (const arg of args) {
      const value = arg.startsWith('-') && arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : arg;
      if (value.startsWith('-') || value.length > 260 || value.includes('://') || !FILE_NAME.test(value)) continue;
      add(files, value.split(/[\\/]/).pop() ?? value);
    }
  }
  return { programs, verbs, files: files.length > FILES_SHOWN ? [...files.slice(0, FILES_SHOWN), '…'] : files };
}
