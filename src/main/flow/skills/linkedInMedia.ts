const IMAGE_HOST = 'media.licdn.com';
const VIDEO_HOST = 'dms.licdn.com';

function onHost(value: unknown, host: string): string {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' && url.hostname === host && !url.username && !url.password && !url.port ? url.toString() : '';
  } catch {
    return '';
  }
}

export function linkedInMediaUrl(value: unknown): string {
  return onHost(value, IMAGE_HOST);
}

export function linkedInVideoUrl(value: unknown): string {
  return onHost(value, VIDEO_HOST);
}

export function isLinkedInMediaHost(host: string): boolean {
  return host.toLowerCase() === IMAGE_HOST;
}
