const inboxes = new Map<string, { waiting: string[]; read: string[] }>();

export const MAX_NOTE_CHARS = 4_000;

export function openNotes(runId: string): void {
  if (runId && !inboxes.has(runId)) inboxes.set(runId, { waiting: [], read: [] });
}

export function closeNotes(runId: string): string[] {
  const left = inboxes.get(runId)?.waiting ?? [];
  inboxes.delete(runId);
  return left;
}

export function takeBackNotes(runId: string): void {
  const inbox = inboxes.get(runId);
  if (inbox) inbox.waiting.unshift(...inbox.read.splice(0));
}

export function postNote(runId: string, text: string): boolean {
  const inbox = inboxes.get(runId);
  const note = text.trim();
  if (!inbox || !note || note.length > MAX_NOTE_CHARS) return false;
  inbox.waiting.push(note);
  return true;
}

export function notesWaiting(runId: string): boolean {
  return (inboxes.get(runId)?.waiting.length ?? 0) > 0;
}

export function takeNotes(runId: string): string[] {
  const inbox = inboxes.get(runId);
  if (!inbox) return [];
  const taken = inbox.waiting.splice(0);
  inbox.read.push(...taken);
  return taken;
}
