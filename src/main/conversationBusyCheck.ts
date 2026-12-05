import type { ConversationBusyReason } from '../shared/conversationMove';
import { conversationBusyReason } from './conversationBusy';

export function busyReasonReader(): (filePath: string) => ConversationBusyReason | null {
  return conversationBusyReason;
}
