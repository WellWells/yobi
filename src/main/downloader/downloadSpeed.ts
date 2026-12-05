export function downloadSpeedText(bytes: number, elapsedMs: number): string {
  const seconds = Math.max(0, elapsedMs) / 1_000;
  const time = `${seconds >= 10 ? Math.round(seconds) : Math.round(seconds * 10) / 10} s`;
  if (seconds < 0.1 || bytes <= 0) return time;
  const rate = bytes / 1_000_000 / seconds;
  return `${time}, ${rate >= 10 ? Math.round(rate) : Math.round(rate * 10) / 10} MB/s`;
}
