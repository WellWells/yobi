import * as fs from 'node:fs/promises';
import { writeFileAtomic } from '../../atomicWrite';
import { encryptSecret, openSecretChecked } from '../../configEncryption';
import { telegramUploadSessionPath } from './sessionPath';

export interface StoredUploadSession {
  fingerprint: string;
  session: string;
}

const VERSION = 1;

export interface UploadSessionStore {
  load(): Promise<StoredUploadSession | null>;
  save(value: StoredUploadSession): Promise<void>;
  remove(): Promise<void>;
}

function parse(plaintext: string): StoredUploadSession | null {
  try {
    const raw = JSON.parse(plaintext) as Partial<StoredUploadSession> & { v?: unknown };
    if (raw.v !== VERSION || typeof raw.fingerprint !== 'string' || typeof raw.session !== 'string') return null;
    if (!raw.fingerprint || !raw.session) return null;
    return { fingerprint: raw.fingerprint, session: raw.session };
  } catch {
    return null;
  }
}

export function createUploadSessionStore(filePath: () => string = telegramUploadSessionPath): UploadSessionStore {
  return {
    async load() {
      const stored = await fs.readFile(filePath(), 'utf-8').catch(() => '');
      if (!stored) return null;
      const { value, failed } = await openSecretChecked(stored.trim(), 'telegram.uploadSession');
      if (failed || !value) return null;
      return parse(value);
    },
    async save(value) {
      const plaintext = JSON.stringify({ v: VERSION, fingerprint: value.fingerprint, session: value.session });
      await writeFileAtomic(filePath(), await encryptSecret(plaintext));
    },
    async remove() {
      await fs.rm(filePath(), { force: true });
    },
  };
}
