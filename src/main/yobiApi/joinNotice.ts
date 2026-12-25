import { dailyAllowance } from '../botPermissions/dailyAllowance';

export const JOIN_NOTICE_EVERY_MS = 15 * 60_000;
export const JOIN_NOTICES_PER_DAY = 6;

export class JoinNotice {
  private readonly allowance = dailyAllowance(JOIN_NOTICES_PER_DAY);
  private quietUntil = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly tell: (waiting: number) => void) {}

  asked(waiting: () => number): void {
    if (this.timer) return;
    const wait = this.quietUntil - Date.now();
    if (wait <= 0) return this.now(waiting);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.now(waiting);
    }, wait);
    this.timer.unref?.();
  }

  private now(waiting: () => number): void {
    const count = waiting();
    if (count === 0 || !this.allowance.take(new Date())) return;
    this.quietUntil = Date.now() + JOIN_NOTICE_EVERY_MS;
    this.tell(count);
  }
}
