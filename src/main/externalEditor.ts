import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { watch, type FSWatcher } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ComposerEditorEvent } from '../shared/types';

export const EDITOR_FILE_NAME = 'yobi-prompt.md';
export const EDITOR_CODE_FILE_NAME = 'yobi-code.js';
export const EDITOR_HANDOFF_MS = 1_500;
export const EDITOR_SAVE_DEBOUNCE_MS = 150;

const TERMINAL_EDITORS = new Set([
  'vi', 'vim', 'nvim', 'nano', 'pico', 'micro', 'hx', 'helix', 'kak', 'ne', 'joe', 'jed', 'mg',
  'ed', 'ex', 'vis', 'mcedit',
]);

export interface EditorLaunch {
  command: string;
  args: string[];
  shell: boolean;
  terminal: boolean;
}

export function editorCommandName(commandLine: string): string {
  const trimmed = commandLine.trim();
  const first = trimmed.startsWith('"') ? trimmed.slice(1).split('"')[0] : trimmed.split(/\s+/)[0];
  return (first.split(/[\\/]/).pop() ?? '').toLowerCase().replace(/\.(exe|cmd|bat|com)$/, '');
}

export function isTerminalEditor(commandLine: string): boolean {
  const name = editorCommandName(commandLine);
  if (name === 'emacs') return /\s(-nw|--no-window-system)(\s|$)/.test(commandLine);
  return TERMINAL_EDITORS.has(name);
}

export function quoteShellArg(value: string, platform: NodeJS.Platform): string {
  if (platform === 'win32') return `"${value}"`;
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export type EditorChoice =
  | { kind: 'auto' }
  | { kind: 'system' }
  | { kind: 'command'; command: string }
  | { kind: 'program'; path: string; args: readonly string[] };

export function resolveEditorLaunch(
  choice: EditorChoice,
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
  file: string,
): EditorLaunch {
  if (choice.kind === 'program') {
    if (platform === 'win32' && /\.(cmd|bat)$/i.test(choice.path)) {
      const command = [choice.path, ...choice.args, file].map((arg) => quoteShellArg(arg, platform)).join(' ');
      return { command, args: [], shell: true, terminal: false };
    }
    return { command: choice.path, args: [...choice.args, file], shell: false, terminal: false };
  }
  const configured = choice.kind === 'command'
    ? choice.command.trim()
    : choice.kind === 'auto' ? (env.VISUAL?.trim() || env.EDITOR?.trim()) : '';
  if (configured) {
    const terminal = isTerminalEditor(configured);
    if (!terminal || platform === 'win32') {
      return { command: `${configured} ${quoteShellArg(file, platform)}`, args: [], shell: true, terminal };
    }
  }
  if (platform === 'win32') return { command: 'notepad.exe', args: [file], shell: false, terminal: false };
  if (platform === 'darwin') return { command: 'open', args: ['-t', file], shell: false, terminal: false };
  return { command: 'xdg-open', args: [file], shell: false, terminal: false };
}

export const MAC_EXTRA_PATH = ['/opt/homebrew/bin', '/usr/local/bin'] as const;

export function launchEnv(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): NodeJS.ProcessEnv {
  if (platform !== 'darwin') return env;
  const dirs = (env.PATH ?? '').split(':').filter(Boolean);
  const missing = MAC_EXTRA_PATH.filter((dir) => !dirs.includes(dir));
  return missing.length > 0 ? { ...env, PATH: [...dirs, ...missing].join(':') } : env;
}

export function normalizeEditedText(raw: string): string {
  return raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
}

export type EditorEvent = ComposerEditorEvent;

export interface EditorSession {
  readonly file: string;
  isOpen(): boolean;
  finish(): Promise<string | null>;
}

export interface EditorSessionDeps {
  choice?: EditorChoice;
  fileName?: string;
  spawn?: (command: string, args: string[], options: SpawnOptions) => ChildProcess;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  tmpRoot?: string;
  now?: () => number;
  debounceMs?: number;
  read?: (file: string) => Promise<string>;
}

export async function openEditorSession(
  text: string,
  onEvent: (event: EditorEvent) => void,
  deps: EditorSessionDeps = {},
): Promise<EditorSession> {
  const now = deps.now ?? Date.now;
  const dir = await fs.mkdtemp(path.join(deps.tmpRoot ?? os.tmpdir(), 'yobi-prompt-'));
  const file = path.join(dir, deps.fileName ?? EDITOR_FILE_NAME);
  await fs.writeFile(file, text, 'utf8');

  let last = normalizeEditedText(text);
  let ended = false;
  let watcher: FSWatcher | null = null;
  let debounce: ReturnType<typeof setTimeout> | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(job: () => Promise<T>): Promise<T> => {
    const run = queue.then(job);
    queue = run.catch(() => undefined);
    return run;
  };

  const read = deps.read ?? ((from: string) => fs.readFile(from, 'utf8'));
  const readChange = async (): Promise<string | null> => {
    const current = await read(file).then(normalizeEditedText, () => null);
    return current === last ? null : current;
  };

  const stop = (): void => {
    ended = true;
    if (debounce) clearTimeout(debounce);
    debounce = null;
    watcher?.close();
    watcher = null;
  };
  const removeDir = (): Promise<void> => fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);

  let ending: Promise<string | null> | null = null;
  const end = (): Promise<string | null> => {
    if (ended) return ending ?? Promise.resolve(null);
    stop();
    ending = serial(readChange).finally(removeDir);
    return ending;
  };
  const fail = async (detail: string): Promise<void> => {
    if (ended) return;
    stop();
    await removeDir();
    onEvent({ kind: 'failed', detail });
  };

  try {
    watcher = watch(dir, () => {
      if (ended) return;
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(() => {
        debounce = null;
        void serial(async () => {
          if (ended) return;
          const changed = await readChange();
          if (changed === null || ended) return;
          last = changed;
          onEvent({ kind: 'saved', text: changed });
        });
      }, deps.debounceMs ?? EDITOR_SAVE_DEBOUNCE_MS);
    });
    watcher.on('error', () => { watcher?.close(); watcher = null; });
  } catch {
    watcher = null;
  }

  const env = deps.env ?? process.env;
  const platform = deps.platform ?? process.platform;
  const launch = resolveEditorLaunch(deps.choice ?? { kind: 'auto' }, env, platform, file);
  const startedAt = now();
  let child: ChildProcess;
  try {
    child = (deps.spawn ?? spawn)(launch.command, launch.args, {
      shell: launch.shell,
      env: launchEnv(env, platform),
      detached: launch.terminal,
      windowsHide: launch.shell && !launch.terminal,
      stdio: 'ignore',
    });
  } catch (err) {
    stop();
    await removeDir();
    throw err;
  }
  child.on('error', (err) => { void fail(err.message); });
  child.on('exit', (code) => {
    if (ended) return;
    if (now() - startedAt < EDITOR_HANDOFF_MS) {
      if (code !== 0) void fail(`${launch.command} exited with code ${code}`);
      return;
    }
    void end().then((changed) => onEvent({ kind: 'closed', text: changed }));
  });

  return {
    file,
    isOpen: () => !ended,
    finish: end,
  };
}
