export interface DailyAllowance {
  take: (now?: Date) => boolean;
  reset: () => void;
}

function localDay(now: Date): string {
  return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
}

export function dailyAllowance(limit: number): DailyAllowance {
  let used: { day: string; count: number } | null = null;
  return {
    take: (now = new Date()) => {
      const day = localDay(now);
      const count = used?.day === day ? used.count : 0;
      if (count >= limit) return false;
      used = { day, count: count + 1 };
      return true;
    },
    reset: () => { used = null; },
  };
}
