import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { openEncryptedQueryable } from './cipherDb';
import { LineError } from './errors';
import { lineUserDataDir, type LineBacking, type OpenedDb } from './lineBacking';
import { LINE_ACCOUNTS_DIR_NAME } from './lineDataDir';
import type { LineStatusReport } from './lineStatus';
import { nativeHistory, nativeSync } from './nativeAccountCalls';
import type { NativeHistoryStatus, NativeSourceFields, NativeSyncReply, NativeSyncRequest } from './nativeAccountsContract';
import { adaptMessage } from './nativeMessageAdapt';

export function historyStatus(s: NativeHistoryStatus, account = ''): LineStatusReport {
  const me = s.me || account;
  return {
    source: 'native',
    ...(me ? { me } : {}),
    ...(s.name ? { name: s.name } : {}),
    ...(s.email ? { email: s.email } : {}),
    ...(s.login ? { login: s.login } : {}),
    ...(s.signed_out === true ? { signed_out: true } : {}),
    ...(s.ended === true ? { ended: true } : {}),
    line_running: s.line_running === true,
    db_path: s.db_path,
    db_size_bytes: s.db_size_bytes,
    ...(s.db_modified_at ? { db_modified_at: s.db_modified_at } : {}),
    ...(s.wal_modified_at ? { wal_modified_at: s.wal_modified_at } : {}),
    key_cached: s.key_cached === true,
    ...(s.messages ? { messages: s.messages } : {}),
    ...(s.newest_message_at ? { newest_message_at: s.newest_message_at } : {}),
    ...(s.oldest_message_at ? { oldest_message_at: s.oldest_message_at } : {}),
    ...(s.stale_chats ? { stale_chats: s.stale_chats as LineStatusReport['stale_chats'] } : {}),
    ...(s.note ? { note: adaptMessage(s.note) } : {}),
  };
}

export class NativeBacking implements LineBacking {
  readonly kind = 'native' as const;
  private lastPath: string | null = null;

  constructor(readonly id: string, private readonly sync?: (req: NativeSyncRequest) => Promise<NativeSyncReply>) {
    if (!/^[A-Za-z0-9]+$/.test(id)) throw new LineError('INVALID_ARGUMENT', 'A LINE account id has only letters and digits.');
  }

  async fetchOpenChat(chatId: string): Promise<string[]> {
    const reply = await (this.sync ?? nativeSync)({ account: this.id, openChat: chatId });
    return (reply.notes ?? []).map(adaptMessage);
  }

  async open(): Promise<OpenedDb> {
    const lend = await nativeHistory({ op: 'open', account: this.id });
    const giveBack = async (): Promise<void> => {
      await nativeHistory({ op: 'close', handle: lend.handle });
    };
    try {
      if (!lend.path || !lend.hexKey || lend.handle === undefined) throw new LineError('DB_UNREADABLE', 'line-cli lent no history.');
      const dbPath = lend.path;
      const hexKey = lend.hexKey;
      const handle = openEncryptedQueryable(dbPath, hexKey, { hex: true });
      this.lastPath = dbPath;
      return {
        handle,
        dbPath,
        dataDir: null,
        core: this.coreSource(),
        reopen: () => openEncryptedQueryable(dbPath, hexKey, { hex: true }),
        release: async () => {
          handle.close();
          await giveBack();
        },
      };
    } catch (err) {
      if (lend.handle !== undefined) await giveBack().catch(() => undefined);
      throw err;
    }
  }

  forget(): void {
  }

  async tokens(): Promise<string[]> {
    return [];
  }

  coreSource(): NativeSourceFields {
    return { source: 'native', account: this.id };
  }

  async status(): Promise<LineStatusReport> {
    const reply = await nativeHistory({ op: 'status', account: this.id });
    if (!reply.status) throw new LineError('DB_UNREADABLE', 'line-cli gave no status for this history.');
    return historyStatus(reply.status, this.id);
  }

  async stoppedNotes(): Promise<string[]> {
    return [];
  }

  async sendStoreDir(): Promise<string> {
    const dir = join(await lineUserDataDir(), LINE_ACCOUNTS_DIR_NAME, this.id);
    await mkdir(dir, { recursive: true });
    return dir;
  }

  databasePath(): string | null {
    return this.lastPath;
  }
}
