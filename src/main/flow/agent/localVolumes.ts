import * as fs from 'node:fs/promises';
import * as path from 'node:path';

export const DRIVE_PROBE_TIMEOUT_MS = 1_500;
export const DRIVE_PROBE_TTL_MS = 60_000;

interface DriveProbe {
  promise: Promise<boolean>;
  settledAt?: number;
  remote?: boolean;
}

export interface DriveProbeDeps {
  realpath: (p: string) => Promise<string>;
  now: () => number;
}

function isDriveForm(real: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(real) || /^[A-Za-z]:$/.test(real);
}

export function createDriveChecker(deps: DriveProbeDeps = { realpath: (p) => fs.realpath(p), now: Date.now }): (abs: string) => Promise<boolean> {
  const probes = new Map<string, DriveProbe>();

  const startProbe = (letter: string): DriveProbe => {
    const probe: DriveProbe = {
      promise: Promise.resolve()
        .then(() => deps.realpath(`${letter}:\\`))
        .then((real) => !isDriveForm(real), () => true)
        .then((remote) => {
          probe.settledAt = deps.now();
          probe.remote = remote;
          return remote;
        }),
    };
    probes.set(letter, probe);
    return probe;
  };

  return async (abs: string): Promise<boolean> => {
    const drive = /^([A-Za-z]):/.exec(path.win32.resolve(abs));
    if (!drive) return true;
    const letter = drive[1].toUpperCase();
    const cached = probes.get(letter);
    if (cached?.settledAt !== undefined && deps.now() - cached.settledAt < DRIVE_PROBE_TTL_MS) return cached.remote === true;
    const probe = cached && cached.settledAt === undefined ? cached : startProbe(letter);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(true), DRIVE_PROBE_TIMEOUT_MS);
    });
    try {
      return await Promise.race([probe.promise, timeout]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
}

const checkDrive = createDriveChecker();

export function isRemoteDrive(abs: string): Promise<boolean> {
  if (process.platform !== 'win32') return Promise.resolve(false);
  return checkDrive(abs);
}
