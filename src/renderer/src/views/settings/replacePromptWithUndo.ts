import { showAppNotice } from '../../hooks/useUiNotifications';

interface ReplacePrompt {
  previous: string;
  next: string;
  edited: boolean;
  commit: (text: string) => Promise<boolean>;
  message: string;
  undoLabel: string;
}

export async function replacePromptWithUndo({ previous, next, edited, commit, message, undoLabel }: ReplacePrompt): Promise<boolean> {
  const saved = await commit(next);
  if (saved && edited) {
    showAppNotice({ message, level: 'info', undo: { label: undoLabel, run: () => { void commit(previous); } } });
  }
  return saved;
}
