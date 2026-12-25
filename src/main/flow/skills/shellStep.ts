import { maskSecrets } from '../../../shared/secretMask';
import { shellEnvOf, stepShell } from '../shellValues';
import { FlowUserError } from '../userError';
import { consoleFallbackEncoding, decodeShellOutput } from './shellOutput';
import { agentCommandEnvironment } from '../../shell/shellRun';
import { runShellProcess } from './shellProcess';

export async function execShell(
  config: Record<string, string>,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<string> {
  const command = config.command ?? '';
  if (!command.trim()) {
    throw new FlowUserError('flow.error.requiredShellCommand', {}, 'The shell step has no command to run');
  }
  const { path: shell, syntax } = stepShell(config);
  const windowsPowerShell = process.platform === 'win32' && syntax === 'powershell';
  const cwd = (config.cwd ?? '').trim();
  const skillDir = (config.skillDir ?? '').trim();
  const agent = config.agentRun === 'true';
  const fallback = await consoleFallbackEncoding();
  const extra: Record<string, string> = { ...shellEnvOf(config), ...(skillDir ? { SKILL_DIR: skillDir } : {}) };
  const env = agent ? agentCommandEnvironment(extra) : Object.keys(extra).length > 0 ? { ...process.env, ...extra } : undefined;
  const options = { timeoutMs, ...(cwd ? { cwd } : {}), ...(env ? { env } : {}), ...(signal ? { signal } : {}) };
  const run = agent && windowsPowerShell
    ? runShellProcess(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command], options)
    : runShellProcess(command, [], { ...options, shell });
  try {
    const { stdout, stderr } = await run;
    return (decodeShellOutput(stdout, fallback) || decodeShellOutput(stderr, fallback)).trim();
  } catch (err) {
    throw readableShellError(err, command, fallback, timeoutMs);
  }
}

const SHELL_ERROR_DETAIL_MAX = 1_000;

function readableShellError(err: unknown, command: string, fallback: string | null, timeoutMs: number): unknown {
  if (!(err instanceof Error)) return err;
  const stderr = (err as { stderr?: unknown }).stderr;
  if (!Buffer.isBuffer(stderr) || !err.message.startsWith('Command failed:')) return err;
  const errorOutput = decodeShellOutput(stderr, fallback);
  const english = maskSecrets(`Command failed: ${command}\n${errorOutput}`, false);
  const fields = err as unknown as Record<string, unknown>;
  const detail = errorOutput.trim();
  const code = String(fields.code ?? '?');
  const shown = detail.length > SHELL_ERROR_DETAIL_MAX ? `${detail.slice(0, SHELL_ERROR_DETAIL_MAX)}…` : detail;
  let readable: FlowUserError;
  if (fields.killed === true) {
    readable = new FlowUserError('flow.error.stepTimeout', { seconds: String(Math.ceil(timeoutMs / 1_000)) }, english);
  } else if (detail) {
    readable = new FlowUserError('flow.error.shellFailed', { code, detail: shown }, english);
  } else {
    readable = new FlowUserError('flow.error.shellFailedQuiet', { code }, english);
  }
  for (const key of ['code', 'killed', 'signal'] as const) {
    if (key in err) Object.assign(readable, { [key]: fields[key] });
  }
  return readable;
}

export interface TrustedCallsOptions {
  command: string;
  cwd: string;
  skillDir?: string;
  timeoutMs: number;
  signal?: AbortSignal;
}

export async function execTrustedCalls(
  calls: readonly { file: string; args: readonly string[] }[],
  options: TrustedCallsOptions,
): Promise<string> {
  const fallback = await consoleFallbackEncoding();
  const deadline = Date.now() + options.timeoutMs;
  const stdout: Buffer[] = [];
  const stderr: Buffer[] = [];
  try {
    for (const call of calls) {
      const result = await runShellProcess(call.file, call.args, {
        ...(options.cwd ? { cwd: options.cwd } : {}),
        timeoutMs: Math.max(1_000, deadline - Date.now()),
        env: agentCommandEnvironment(options.skillDir ? { SKILL_DIR: options.skillDir } : {}),
        ...(options.signal ? { signal: options.signal } : {}),
      });
      stdout.push(result.stdout);
      stderr.push(result.stderr);
    }
  } catch (err) {
    if (stdout.length > 0 && err instanceof Error && !('killed' in err)) Object.assign(err, { killed: false });
    throw readableShellError(err, options.command, fallback, options.timeoutMs);
  }
  return (decodeShellOutput(Buffer.concat(stdout), fallback) || decodeShellOutput(Buffer.concat(stderr), fallback)).trim();
}
