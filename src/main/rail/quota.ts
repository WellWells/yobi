import { minutesToTaipeiMidnight, taipeiClock } from './railTime';

export const TIMETABLE_RESERVE = 2;

export class TdxQuota {
  private remaining: number | null = null;
  private observedOn = '';
  private exhaustedUntil = 0;

  constructor(private readonly now: () => Date) {}

  observe(headers: Headers, status: number): void {
    const now = this.now();
    if (status === 429) {
      this.remaining = 0;
      this.observedOn = taipeiClock(now).date;
      this.exhaustedUntil = now.getTime() + minutesToTaipeiMidnight(now) * 60_000;
      return;
    }
    const raw = headers.get('x-ratelimit-remaining-day');
    const value = raw === null ? Number.NaN : Number(raw);
    if (!Number.isFinite(value)) return;
    this.remaining = value;
    this.observedOn = taipeiClock(now).date;
  }

  private current(): number | null {
    if (this.remaining === null) return null;
    return this.observedOn === taipeiClock(this.now()).date ? this.remaining : null;
  }

  exhausted(): boolean {
    return this.now().getTime() < this.exhaustedUntil;
  }

  canSpendTimetable(): boolean {
    const left = this.current();
    return !this.exhausted() && (left === null || left > 0);
  }

  canSpendLive(): boolean {
    const left = this.current();
    return !this.exhausted() && (left === null || left > TIMETABLE_RESERVE);
  }

  liveInterval(floorMs: number): number {
    const left = this.current();
    if (left === null) return floorMs;
    const spare = left - TIMETABLE_RESERVE;
    if (spare <= 0) return Number.POSITIVE_INFINITY;
    return Math.max(floorMs, (minutesToTaipeiMidnight(this.now()) * 60_000) / spare);
  }

  snapshot(): { remaining: number | null; exhausted: boolean } {
    return { remaining: this.current(), exhausted: this.exhausted() };
  }
}
