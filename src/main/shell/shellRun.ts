import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { killProcessTree } from '../youtubeDownload/processTree';
import { consoleFallbackEncoding, decodeShellOutput } from '../flow/skills/shellOutput';
import { cleanTerminalText, lastLines, OutputCapture, type OutputText } from './shellOutputText';
import type { ResolvedShell } from './defaultShell';

export interface ShellInvocation {
  file: string;
  args: string[];
  verbatim: boolean;
  detached: boolean;
}

export interface WrapperFiles {
  cwd: string;
  code: string;
}

function powershellLiteral(text: string): string {
  return `'${text.replace(/['‘’‚‛]/g, (quote) => quote + quote)}'`;
}

function posixLiteral(text: string): string {
  return `'${text.replace(/'/g, `'\\''`)}'`;
}

function fishLiteral(text: string): string {
  return `'${text.replace(/[\\']/g, (ch) => `\\${ch}`)}'`;
}

export function shellInvocation(shell: ResolvedShell, command: string, cwd: string, files: WrapperFiles): ShellInvocation {
  switch (shell.kind) {
    case 'pwsh':
    case 'powershell': {
      const script = [
        [
          "$ProgressPreference = 'SilentlyContinue'",
          "if ($PSStyle) { $PSStyle.OutputRendering = 'PlainText' }",
          `Set-Location -LiteralPath ${powershellLiteral(cwd)}`,
        ].join('; '),
        command,
        '$__yobiOk = $?',
        '$__yobiCode = $global:LASTEXITCODE',
        `try { (Get-Location).ProviderPath | Set-Content -LiteralPath ${powershellLiteral(files.cwd)} -Encoding utf8 } catch {}`,
        'if ($__yobiOk) { exit 0 }',
        'if ($__yobiCode) { exit $__yobiCode }',
        'exit 1',
      ].join('\n');
      return {
        file: shell.path,
        args: ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
        verbatim: false,
        detached: false,
      };
    }
    case 'cmd': {
      const lines = command.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      const line = `${lines.join(' & ')} & call echo %^errorlevel%> "${files.code}" & cd> "${files.cwd}"`;
      return { file: shell.path, args: ['/d', '/s', '/c', `"${line}"`], verbatim: true, detached: false };
    }
    case 'fish': {
      const script = [
        `cd ${fishLiteral(cwd)}`,
        command,
        'set __yobi_rc $status',
        `pwd > ${fishLiteral(files.cwd)} 2>/dev/null`,
        'exit $__yobi_rc',
      ].join('\n');
      return { file: shell.path, args: ['-l', '-c', script], verbatim: false, detached: true };
    }
    case 'posix': {
      const script = [
        `cd -- ${posixLiteral(cwd)}`,
        command,
        '__yobi_rc=$?',
        `pwd > ${posixLiteral(files.cwd)} 2>/dev/null`,
        'exit $__yobi_rc',
      ].join('\n');
      return { file: shell.path, args: ['-l', '-c', script], verbatim: false, detached: true };
    }
  }
}

export function commandEnvironment(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined || /^ELECTRON_/i.test(key)) continue;
    env[key] = value;
  }
  env.GIT_TERMINAL_PROMPT = '0';
  return env;
}

const CREDENTIAL_ENV_NAME = /(?:API_?KEY|_KEY|TOKEN|SECRET|PASSWORD|PASSWD|_PAT|CREDENTIALS?)$/i;

export function agentCommandEnvironment(extra: Record<string, string> = {}, source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env = commandEnvironment(source);
  for (const key of Object.keys(env)) {
    if (CREDENTIAL_ENV_NAME.test(key)) delete env[key];
  }
  return { ...env, ...extra };
}

export interface ShellRunOptions {
  shell: ResolvedShell;
  command: string;
  cwd: string;
  signal: AbortSignal;
  onProgress?: (latest: string) => void;
}

export interface ShellRunResult {
  output: OutputText;
  exitCode: number | null;
  stopped: boolean;
  cwdAfter: string;
}

export class ShellStartError extends Error {
  constructor(readonly shell: ResolvedShell, cause: string) {
    super(`Could not start ${shell.label} (${shell.path}): ${cause}`);
    this.name = 'ShellStartError';
  }
}

const PROGRESS_INTERVAL_MS = 150;
const PROGRESS_BYTES = 16 * 1024;
const PROGRESS_LINES = 40;

const STOP_WAIT_MS = 1_000;

const running = new Set<ChildProcess>();

function endTree(child: ChildProcess): void {
  if (child.pid && !(process.platform === 'win32' && child.exitCode !== null)) killProcessTree(child.pid);
}

export function stopAllShellRuns(): void {
  for (const child of running) endTree(child);
  running.clear();
}

async function readWrapperFile(file: string, fallback: string | null): Promise<string> {
  try {
    const text = decodeShellOutput(await fs.readFile(file), fallback);
    return text.replace(/^﻿/, '').trim();
  } catch {
    return '';
  }
}

export async function runShellCommand(options: ShellRunOptions): Promise<ShellRunResult> {
  const { shell, command, cwd, signal } = options;
  const token = randomUUID();
  const files: WrapperFiles = {
    cwd: path.join(os.tmpdir(), `.yobi-shell-${token}.cwd`),
    code: path.join(os.tmpdir(), `.yobi-shell-${token}.code`),
  };
  const invocation = shellInvocation(shell, command, cwd, files);
  const fallback = await consoleFallbackEncoding();
  const capture = new OutputCapture();
  const decode = (bytes: Buffer): string => cleanTerminalText(decodeShellOutput(bytes, fallback));

  let stopped = signal.aborted;
  const exitCode = stopped ? null : await new Promise<number | null>((resolve, reject) => {
    let child: ChildProcess;
    try {
      child = spawn(invocation.file, invocation.args, {
        cwd,
        env: commandEnvironment(),
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        windowsVerbatimArguments: invocation.verbatim,
        detached: invocation.detached,
      });
    } catch (err) {
      reject(new ShellStartError(shell, err instanceof Error ? err.message : String(err)));
      return;
    }
    running.add(child);

    let progressTimer: ReturnType<typeof setTimeout> | null = null;
    const report = (): void => {
      progressTimer = null;
      options.onProgress?.(lastLines(decode(capture.latest(PROGRESS_BYTES)), PROGRESS_LINES));
    };
    const onData = (chunk: Buffer): void => {
      capture.push(chunk);
      if (options.onProgress && !progressTimer) progressTimer = setTimeout(report, PROGRESS_INTERVAL_MS);
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);

    let giveUp: ReturnType<typeof setTimeout> | null = null;
    const finish = (code: number | null): void => {
      running.delete(child);
      signal.removeEventListener('abort', stop);
      if (progressTimer) clearTimeout(progressTimer);
      if (giveUp) clearTimeout(giveUp);
      resolve(stopped ? null : code);
    };
    const stop = (): void => {
      stopped = true;
      endTree(child);
      giveUp ??= setTimeout(() => {
        child.stdout?.destroy();
        child.stderr?.destroy();
        finish(null);
      }, STOP_WAIT_MS);
    };
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });

    child.once('error', (err) => {
      running.delete(child);
      signal.removeEventListener('abort', stop);
      if (progressTimer) clearTimeout(progressTimer);
      if (giveUp) clearTimeout(giveUp);
      reject(new ShellStartError(shell, err.message));
    });
    child.once('close', finish);
  }).catch(async (err: unknown) => {
    await Promise.all([fs.rm(files.cwd, { force: true }), fs.rm(files.code, { force: true })]);
    throw err;
  });

  const [cwdAfter, codeText] = await Promise.all([
    readWrapperFile(files.cwd, fallback),
    shell.kind === 'cmd' ? readWrapperFile(files.code, fallback) : Promise.resolve(''),
  ]);
  await Promise.all([fs.rm(files.cwd, { force: true }), fs.rm(files.code, { force: true })]);

  const captured = capture.bytes();
  const cmdCode = /^-?\d+$/.test(codeText) ? Number(codeText) : null;
  return {
    output: {
      head: decode(captured.head),
      tail: captured.droppedLines > 0 ? decode(captured.tail) : '',
      droppedLines: captured.droppedLines,
    },
    exitCode: stopped ? null : (shell.kind === 'cmd' && cmdCode !== null ? cmdCode : exitCode),
    stopped,
    cwdAfter: cwdAfter || cwd,
  };
}
