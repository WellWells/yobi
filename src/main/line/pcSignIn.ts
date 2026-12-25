import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { writeFileAtomic } from '../atomicWrite';
import type { NativeOutcome } from './nativeContract';

const SILENT_MS = 5 * 60_000;
export const PC_QUIET_MS = 6 * 3_600_000;

export function pcSignInFile(dir: string): string {
  return join(dir, 'pc-sign-in.json');
}

export class PcSignIn {
  private refusedAt: number | null = null;

  constructor(private readonly dir: () => Promise<string>, private readonly now: () => number = Date.now) {}

  async answered(outcome: NativeOutcome): Promise<void> {
    if (outcome === 'auth') await this.keep(this.now());
    else if (outcome === 'ok' && (await this.read()) > 0) await this.keep(0);
  }

  async signedOut(lastWriteMs: number): Promise<boolean> {
    const refusedAt = await this.read();
    return refusedAt > lastWriteMs && this.now() - lastWriteMs > SILENT_MS;
  }

  private async read(): Promise<number> {
    this.refusedAt ??= await this.load();
    return this.refusedAt;
  }

  private async load(): Promise<number> {
    try {
      const kept: unknown = JSON.parse(await readFile(pcSignInFile(await this.dir()), 'utf8'));
      const at = (kept as { refusedAt?: unknown } | null)?.refusedAt;
      return typeof at === 'number' && Number.isFinite(at) ? at : 0;
    } catch {
      return 0;
    }
  }

  private async keep(refusedAt: number): Promise<void> {
    this.refusedAt = refusedAt;
    try {
      const dir = await this.dir();
      await mkdir(dir, { recursive: true });
      await writeFileAtomic(pcSignInFile(dir), JSON.stringify({ refusedAt }));
    } catch {
    }
  }
}
