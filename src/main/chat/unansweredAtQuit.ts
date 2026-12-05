import { getLangCache, t } from '../i18n';

export type QuitKeep = (reason: string) => Promise<unknown> | null;

const QUIT_WAIT_FOR_QUESTIONS_MS = 3_000;
const keeps = new Set<QuitKeep>();
let quitHeld = false;

export function keepQuestionAtQuit(keep: QuitKeep): () => void {
  keeps.add(keep);
  return () => {
    keeps.delete(keep);
  };
}

export function keepUnansweredAtQuit(reason: string): Promise<unknown>[] {
  const pending: Promise<unknown>[] = [];
  for (const keep of [...keeps]) {
    try {
      const kept = keep(reason);
      if (kept) pending.push(kept);
    } catch {
    }
  }
  return pending;
}

export function holdQuitForUnansweredSends(event: { preventDefault: () => void }, quit: () => void): boolean {
  if (quitHeld) return false;
  const pending = keepUnansweredAtQuit(t(getLangCache(), 'chat.failed.appClosed'));
  if (pending.length === 0) return false;
  quitHeld = true;
  event.preventDefault();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, QUIT_WAIT_FOR_QUESTIONS_MS);
  });
  void Promise.race([Promise.allSettled(pending), limit]).finally(() => {
    clearTimeout(timer);
    quit();
  });
  return true;
}

export function __resetQuitKeeps(): void {
  keeps.clear();
  quitHeld = false;
}
