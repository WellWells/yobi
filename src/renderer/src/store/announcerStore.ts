import { create } from 'zustand';

interface AnnouncerState {
  message: string;
  seq: number;
}

export const useAnnouncerStore = create<AnnouncerState>(() => ({ message: '', seq: 0 }));

let sameTask: string[] | null = null;

export function announce(text: string, options?: { together?: boolean }): void {
  const message = text.trim();
  if (!message) return;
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
