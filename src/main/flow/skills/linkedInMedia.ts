/*
 * LinkedIn's media hosts. Every address on them is signed, its size inside the signature: it is used
 * as the page wrote it, never rewritten. Icons (`static.licdn.com`) are not a post's pictures.
 */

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

/** A picture's address, or one of a document's own lists; "" for anything else. */
export function linkedInMediaUrl(value: unknown): string {
  return onHost(value, IMAGE_HOST);
}

/** A video file's address; "" for anything else. */
export function linkedInVideoUrl(value: unknown): string {
  return onHost(value, VIDEO_HOST);
}

/** A `validateRedirectHost` check: a document's lists stay on the picture host. */
export function isLinkedInMediaHost(host: string): boolean {
  return host.toLowerCase() === IMAGE_HOST;
}
