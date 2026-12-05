import { stripSystemInstruction } from '../i18n';
import type { Task } from '../../shared/types';

export function taskPromptForOutput(task: Pick<Task, 'prompt' | 'displayPrompt'>): string {
  return task.displayPrompt?.trim() ? task.displayPrompt.trim() : stripSystemInstruction(task.prompt);
}
