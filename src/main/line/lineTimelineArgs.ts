export const NOTE_ID_NAMES = ['id', 'post_id', 'note_id'] as const;

export const ALBUM_ID_NAMES = ['id', 'album_id'] as const;

export function timelineArg(args: Readonly<Record<string, unknown>>, ...names: string[]): unknown {
  for (const name of names) {
    const value = args[name];
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value) && value.length === 0) continue;
    return value;
  }
  return undefined;
}
