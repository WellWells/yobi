const REMEMBERED = 1_000;

export function createDeliveredOnce(): (eventId: string | undefined) => boolean {
  const had = new Set<string>();
  return (eventId) => {
    if (!eventId) return false;
    if (had.has(eventId)) return true;
    had.add(eventId);
    if (had.size > REMEMBERED) had.delete(had.values().next().value as string);
    return false;
  };
}
