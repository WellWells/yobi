export type PostAudience = 'public' | 'restricted' | 'unknown';

export function combineAudience(parts: readonly PostAudience[]): PostAudience {
  if (parts.length === 0) return 'unknown';
  if (parts.includes('restricted')) return 'restricted';
  return parts.every((part) => part === 'public') ? 'public' : 'unknown';
}

export function audienceFromFlag(isPublic: unknown): PostAudience {
  if (isPublic === true) return 'public';
  return isPublic === false ? 'restricted' : 'unknown';
}
