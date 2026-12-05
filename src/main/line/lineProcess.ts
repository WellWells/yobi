import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const FIND_LINE_PROCESS_PS = `
$proc = $null
$unchecked = $null
foreach ($p in @(Get-Process -Name LINE -ErrorAction SilentlyContinue)) {
  $verdict = 'unknown'
  try {
    if ($p.Path) {
      $product = [System.Diagnostics.FileVersionInfo]::GetVersionInfo($p.Path).ProductName
      if ($product -and $product.Trim() -ieq 'LINE') { $verdict = 'line' } else { $verdict = 'other' }
    }
  } catch { $verdict = 'unknown' }
  if ($verdict -eq 'line') { $proc = $p; break }
  if ($verdict -eq 'unknown' -and -not $unchecked) { $unchecked = $p }
}
if (-not $proc) { $proc = $unchecked }
`;

const RUNNING_SCRIPT = `
$ErrorActionPreference = 'Stop'
${FIND_LINE_PROCESS_PS}
if ($proc) { Write-Output 'LINE:RUNNING' } else { Write-Output 'LINE:STOPPED' }
`;

const CHECK_TIMEOUT_MS = 15_000;

async function runCheck(): Promise<string> {
  const encoded = Buffer.from(RUNNING_SCRIPT, 'utf16le').toString('base64');
  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
    { windowsHide: true, timeout: CHECK_TIMEOUT_MS },
  );
  return stdout;
}

export async function lineRunning(run: () => Promise<string> = runCheck): Promise<boolean | null> {
  try {
    const out = await run();
    if (out.includes('LINE:RUNNING')) return true;
    if (out.includes('LINE:STOPPED')) return false;
    return null;
  } catch {
    return null;
  }
}
