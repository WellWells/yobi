import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

function mainCheckout(dir: string): string | null {
  const dotGit = path.join(dir, '.git');
  let stat: fs.Stats;
  try {
    stat = fs.statSync(dotGit);
  } catch {
    return null;
  }
  if (stat.isDirectory()) return dir;
  const gitdir = /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(dotGit, 'utf8'))?.[1];
  if (!gitdir) return null;
  const worktreeGit = path.resolve(dir, gitdir);
  let common: string;
  try {
    common = path.resolve(worktreeGit, fs.readFileSync(path.join(worktreeGit, 'commondir'), 'utf8').trim());
  } catch {
    return dir;
  }
  return path.basename(common) === '.git' ? path.dirname(common) : dir;
}

export function projectTmpRoot(start: string = process.cwd()): string {
  for (let dir = path.resolve(start); ; dir = path.dirname(dir)) {
    const main = mainCheckout(dir);
    if (main) return path.join(main, '.tmp');
    if (fs.existsSync(path.join(dir, 'scripts', 'projectTmp.ts'))) return path.join(dir, '.tmp');
    if (path.dirname(dir) === dir) return path.join(path.resolve(start), '.tmp');
  }
}

export function applyProjectTmp(env: NodeJS.ProcessEnv, start?: string): string | null {
  if (env.VITEST) return null;
  const dir = projectTmpRoot(start);
  fs.mkdirSync(dir, { recursive: true });
  env.YOBI_SYSTEM_TEMP ??= os.tmpdir();
  env.TEMP = env.TMP = env.TMPDIR = env.YOBI_PROJECT_TMP = dir;
  return dir;
}

export function appEnv(extra: NodeJS.ProcessEnv = {}, env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const system = env.YOBI_SYSTEM_TEMP;
  return { ...env, ...(system ? { TEMP: system, TMP: system, TMPDIR: system } : {}), ...extra };
}
