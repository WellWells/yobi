/*
 * How fast a download went, for the log line that saves it: the time from the first request to the
 * finished file (FFmpeg's merge included) and the average rate over it. Without it there is nothing
 * to compare when the download path changes (segments in flight, yt-dlp's fragments).
 */

/** `12.3 s, 2.8 MB/s`; the rate is left out when the time is too short to mean anything. */
export function downloadSpeedText(bytes: number, elapsedMs: number): string {
  const seconds = Math.max(0, elapsedMs) / 1_000;
  const time = `${seconds >= 10 ? Math.round(seconds) : Math.round(seconds * 10) / 10} s`;
  if (seconds < 0.1 || bytes <= 0) return time;
  const rate = bytes / 1_000_000 / seconds;
  return `${time}, ${rate >= 10 ? Math.round(rate) : Math.round(rate * 10) / 10} MB/s`;
}
