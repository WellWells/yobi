import type { Task } from '../../shared/types';

export interface TaskChatContext {
  temporary: boolean;
  useTemporaryContext: boolean;
  conversationPath: string | null;
}

export function resolveTaskChatContext(task: Task, tempChatMode: boolean): TaskChatContext {
  const temporary = tempChatMode && !task.replyTarget && !task.lineReplyTarget;
  return {
    temporary,
    useTemporaryContext: temporary && (task.source ?? 'ui') === 'ui',
    conversationPath: temporary ? null : (task.conversationPath ?? null),
  };
}
