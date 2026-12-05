import type { SearchObject } from 'imapflow';
import type { AddressLike, BodyStructureLike } from './mailMessage';

export type SpecialUse = '\\Inbox' | '\\All' | '\\Archive' | '\\Drafts' | '\\Flagged' | '\\Junk' | '\\Sent' | '\\Trash';

export interface MailFolder {
  path: string;
  name: string;
  specialUse?: SpecialUse;
  unread?: number;
  total?: number;
}

export interface RawMessage {
  uid: number;
  emailId?: string;
  messageId?: string;
  from?: AddressLike[];
  replyTo?: AddressLike[];
  to?: AddressLike[];
  subject?: string;
  date?: Date;
  flags: readonly string[];
  labels?: readonly string[];
  bodyStructure?: BodyStructureLike;
  size?: number;
}

export interface OpenFolder {
  readonly path: string;
  readonly uidValidity: string;
  search(criteria: SearchObject): Promise<number[]>;
  fetch(uids: readonly number[]): Promise<RawMessage[]>;
  emailIds?(uids: readonly number[]): Promise<Pick<RawMessage, 'uid' | 'emailId'>[]>;
  source(uid: number): Promise<Buffer | null>;
  addFlags(uids: readonly number[], flags: readonly string[]): Promise<void>;
  removeFlags(uids: readonly number[], flags: readonly string[]): Promise<void>;
  addLabels(uids: readonly number[], labels: readonly string[]): Promise<void>;
  removeLabels(uids: readonly number[], labels: readonly string[]): Promise<void>;
  move(uids: readonly number[], destination: string): Promise<void>;
}

export interface AppendResult {
  uid?: number;
  uidValidity?: string;
}

export interface MailBackend {
  readonly gmail: boolean;
  folders(withCounts: boolean): Promise<MailFolder[]>;
  withFolder<T>(path: string, work: (folder: OpenFolder) => Promise<T>): Promise<T>;
  append(path: string, raw: Buffer, flags: readonly string[]): Promise<AppendResult>;
}
