export function isWebClient(): boolean {
  return typeof document !== 'undefined' && document.documentElement.hasAttribute('data-web');
}

export function isInstalledWebClient(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function isIosWebClient(): boolean {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (isAppleWebClient() && navigator.maxTouchPoints > 1);
}

export function isAppleWebClient(): boolean {
  return /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);
}

export function isAndroidWebClient(): boolean {
  return /Android/.test(navigator.userAgent);
}

export function nativePlatform(): 'ios' | 'android' | null {
  if (!isWebClient()) return null;
  if (isIosWebClient()) return 'ios';
  return isAndroidWebClient() ? 'android' : null;
}
