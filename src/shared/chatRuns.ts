export interface ChatRun {
  id: string;
  kind: 'chat' | 'agent' | 'command';
  conversationPath: string;
  prompt: string;
  attachments?: string[];
  beganAt: number;
}
