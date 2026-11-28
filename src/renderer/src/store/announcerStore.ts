import { create } from 'zustand';

interface AnnouncerState {
  message: string;
  /** Bumped on every announcement, so the same words said twice still change the region. */
  seq: number;
}

/** What the window's one polite live region (`LiveAnnouncer`) says next. */
export const useAnnouncerStore = create<AnnouncerState>(() => ({ message: '', seq: 0 }));

/** The sentences already said in the current task; cleared at its end. */
let sameTask: string[] | null = null;

/**
 * Tells a screen reader something that happened out of its sight (WCAG 4.1.3): short, in the UI
 * language, never the content itself (a reply is "reply complete", not the answer). Polite: it waits
 * for the reader to finish. Errors are toasts with `role="alert"` and do not come through here.
 */
export function announce(text: string, options?: { together?: boolean }): void {
  const message = text.trim();
  if (!message) return;
  // `together`: independent facts (several status lines appearing in one commit) are joined to
  // what was already said in this task, once each, so none is replaced before it is heard. Without
  // it the newest sentence replaces the older one (a drag: "over slot 3" supersedes "picked up").
  if (options?.together && sameTask) {
    if (sameTask.includes(message)) return;
    sameTask.push(message);
    useAnnouncerStore.setState({ message: sameTask.join(' ') });
    return;
  }
  if (!sameTask) queueMicrotask(() => { sameTask = null; });
  sameTask = [message];
  useAnnouncerStore.setState((state) => ({ message, seq: state.seq + 1 }));
}
