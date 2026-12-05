import { execFile } from 'node:child_process';

let cached: Promise<boolean> | undefined;

function probe(): Promise<boolean> {
  if (process.platform !== 'win32') {
    return Promise.resolve(typeof process.getuid === 'function' && process.getuid() === 0);
  }
  return new Promise<boolean>((resolve) => {
    try {
      execFile('fltmc.exe', [], { windowsHide: true, timeout: 5_000 }, (err) => resolve(!err));
    } catch {
      resolve(false);
    }
  });
}

export function isElevated(): Promise<boolean> {
  cached ??= probe();
  return cached;
}
