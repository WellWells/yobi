export const RELAUNCH_FLAG = '--yobi-relaunched';

export function relaunchArgs(argv: readonly string[] = process.argv): string[] {
  return [...argv.slice(1).filter((arg) => arg !== RELAUNCH_FLAG), RELAUNCH_FLAG];
}

export function launchedByRelaunch(argv: readonly string[] = process.argv): boolean {
  return argv.includes(RELAUNCH_FLAG);
}
