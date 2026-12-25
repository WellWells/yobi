import { stat } from 'node:fs/promises';
import { LineError } from './errors';

export type ApprovedSend = Readonly<{
  to: string;
  from: string;
  files: readonly { size?: number; modified?: number }[];
  tags: readonly string[];
}>;

export type ApprovedChange = Pick<ApprovedSend, 'to' | 'from'>;

export type ChangeGate = (owner: string, chatId: string) => void;

export interface OutgoingMessage {
  tags: readonly string[];
  file?: { path: string; at: number };
}

export type SendGate = (owner: string, target: string, message: OutgoingMessage) => void | Promise<void>;

function notSent(why: string): LineError {
  return new LineError('SEND_FAILED', `not sent: ${why}`);
}

function sameChatAndSender(approved: ApprovedChange, owner: string, chatId: string): void {
  if (owner !== approved.from || chatId !== approved.to) {
    throw notSent('the chat or the LINE account is not the one the user approved any more; propose it again');
  }
}

export function changeGate(approved: ApprovedChange | undefined, signal: AbortSignal | undefined): ChangeGate {
  return (owner, chatId) => {
    if (signal?.aborted) throw notSent('the request was stopped');
    if (approved) sameChatAndSender(approved, owner, chatId);
  };
}

export function holdsTo(approved: ApprovedSend): SendGate {
  return async (owner, target, { tags, file }) => {
    sameChatAndSender(approved, owner, target);
    if (tags.join('\n') !== approved.tags.join('\n')) {
      throw notSent('the people it tags are not the ones the user approved any more; propose the message again');
    }
    if (!file) return;
    const then = approved.files[file.at];
    const now = await stat(file.path).catch(() => null);
    if (!then || !now || now.size !== then.size || Math.round(now.mtimeMs) !== then.modified) {
      throw notSent(`${file.path} changed after the user approved it; propose the message again`);
    }
  };
}
