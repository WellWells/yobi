export function parseJsonStringArray(value: string): string[] | null {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) && parsed.every((item): item is string => typeof item === 'string') ? parsed : null;
  } catch {
    return null;
  }
}

export function looksLikeWebUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  return url.hostname === 'localhost' || url.hostname.includes('.') || url.hostname.startsWith('[');
}

function isListItem(piece: string): boolean {
  return /^\{\{[^{}]+\}\}$/.test(piece) || looksLikeWebUrl(piece);
}

export function splitUrlListText(value: string): string[] {
  return value.split(/[\r\n]+/).map((line) => line.trim()).filter(Boolean).flatMap((line) => {
    const pieces = line.split(',').map((piece) => piece.trim()).filter(Boolean);
    return pieces.length > 1 && pieces.every(isListItem) ? pieces : [line];
  });
}
