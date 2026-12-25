import type { MemberAnswer, MemberHome, MemberQuestion, PersonConversationDoc } from '../../../../shared/people';
import { IPC } from '../../../../shared/types';
import { webTransport } from '../webTransport';

export const memberApi = {
  home: (): Promise<MemberHome> => webTransport.invoke(IPC.MEMBER_HOME),
  read: (id: string): Promise<PersonConversationDoc | null> => webTransport.invoke(IPC.MEMBER_READ, id),
  ask: (question: MemberQuestion): Promise<MemberAnswer> => webTransport.invoke(IPC.MEMBER_ASK, question),
  stop: (): Promise<void> => webTransport.invoke(IPC.MEMBER_STOP),
  rename: (id: string, title: string): Promise<boolean> => webTransport.invoke(IPC.MEMBER_RENAME, id, title),
  remove: (id: string): Promise<boolean> => webTransport.invoke(IPC.MEMBER_DELETE, id),
};
