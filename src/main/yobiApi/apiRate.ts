export const API_ASKS_PER_MINUTE = 10;
export const API_LOOKUPS_PER_MINUTE = 60;
const WINDOW_MS = 60_000;

export class ApiRate {
  private readonly asked = new Map<string, number[]>();

  constructor(private readonly now: () => number = Date.now, private readonly perMinute = API_ASKS_PER_MINUTE) {}

  take(keyId: string): number {
    const now = this.now();
    const recent = (this.asked.get(keyId) ?? []).filter((at) => now - at < WINDOW_MS);
    if (recent.length >= this.perMinute) {
      this.asked.set(keyId, recent);
      return Math.max(1, Math.ceil((recent[0] + WINDOW_MS - now) / 1_000));
    }
    this.asked.set(keyId, [...recent, now]);
    return 0;
  }
}
