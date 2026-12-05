const raw = (
  (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform
  ?? navigator.userAgent
  ?? ''
).toLowerCase();

export const hostPlatform: 'darwin' | 'win32' | 'linux' = raw.includes('mac')
  ? 'darwin'
  : raw.includes('win') ? 'win32' : 'linux';

export function markHostPlatform(root: HTMLElement = document.documentElement): void {
  root.dataset.platform = hostPlatform;
}
