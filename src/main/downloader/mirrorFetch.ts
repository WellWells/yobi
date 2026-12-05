import { assertStreamUrl } from './streamFetch';
import type { FetchLike, HostAllowlist } from './streamFetch';

function hostOf(url: string): string {
  return new URL(url).hostname.toLowerCase();
}

export interface MirrorLinksOptions {
  isAllowedHost: HostAllowlist;
  label: string;
  onLog?: (line: string) => void;
}

export class MirrorLinks {
  private readonly others = new Map<string, readonly string[]>();
  private readonly answered = new Map<string, string>();
  private readonly refused = new Set<string>();

  constructor(private readonly options: MirrorLinksOptions) {}

  add(urls: readonly string[]): string | null {
    const usable = [...new Set(urls)].filter((url) => this.usable(url));
    if (usable.length === 0) return null;
    this.others.set(usable[0], usable.slice(1));
    return usable[0];
  }

  private usable(url: string): boolean {
    try {
      assertStreamUrl(url, this.options.isAllowedHost);
      return true;
    } catch {
      return false;
    }
  }

  private order(url: string): string[] {
    const all = [url, ...(this.others.get(url) ?? [])];
    const answered = this.answered.get(url);
    const ranked = answered ? [answered, ...all.filter((u) => u !== answered)] : all;
    return [...ranked.filter((u) => !this.refused.has(hostOf(u))), ...ranked.filter((u) => this.refused.has(hostOf(u)))];
  }

  private giveUp(address: string, why: string, next: string | undefined): void {
    this.refused.add(hostOf(address));
    const then = next ? `trying ${hostOf(next)}` : 'no other address left';
    this.options.onLog?.(`[${this.options.label}] ${hostOf(address)} ${why} — ${then}`);
  }

  fetch(base: FetchLike): FetchLike {
    return async (url, init) => {
      const addresses = this.order(url);
      let failed: Response | undefined;
      let error: unknown;
      for (const [index, address] of addresses.entries()) {
        const next = addresses[index + 1];
        try {
          const response = await base(address, init);
          if (response.status < 400) {
            await failed?.body?.cancel().catch(() => {});
            if (address !== url) this.answered.set(url, address);
            return response;
          }
          this.giveUp(address, `answered ${response.status}`, next);
          await failed?.body?.cancel().catch(() => {});
          failed = response;
        } catch (err) {
          if (init.signal?.aborted) {
            this.refused.add(hostOf(address));
            await failed?.body?.cancel().catch(() => {});
            throw err;
          }
          this.giveUp(address, `did not answer (${err instanceof Error ? err.message : String(err)})`, next);
          error = err;
        }
      }
      if (failed) return failed;
      throw error;
    };
  }
}
