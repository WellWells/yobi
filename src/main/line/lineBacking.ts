import { join } from 'node:path';
import { openEncryptedQueryable, preflightDbAccess, probeKey, type EncryptedHandle } from './cipherDb';
import { LineError, linePcOffError } from './errors';
import { extractLineKey } from './keyExtractor';
import { LINE_DIR_NAME } from './lineDataDir';
import { forgetStoredLineKey, loadStoredLineKey, rememberLineKey } from './lineKeyStore';
import { lineRunning } from './lineProcess';
import { buildStatus, statDbFiles, stoppedNote, type LineStatusReport } from './lineStatus';
import { locateLinePaths } from './locator';
import type { NativeSourceFields } from './nativeAccountsContract';
import type { LineReader } from './reader';
import { extractAccessTokens } from './tokenExtractor';

export interface OpenedDb {
  handle: EncryptedHandle;
  dbPath: string;
  dataDir: string | null;
  reopen(): EncryptedHandle;
  release(): Promise<void>;
}

export interface LineBacking {
  readonly id: string;
  readonly kind: 'pc' | 'native';
  open(opts: { scan: boolean }): Promise<OpenedDb>;
  forget(): void;
  tokens(): Promise<string[]>;
  coreSource(): NativeSourceFields;
  status(cached: () => Promise<LineReader | null>): Promise<LineStatusReport>;
  stoppedNotes(): Promise<string[]>;
  sendStoreDir(): Promise<string>;
  databasePath(): string | null;
  fetchOpenChat?(chatId: string): Promise<string[]>;
}

const RUNNING_TTL_MS = 10_000;

export async function lineUserDataDir(): Promise<string> {
  const { app } = await import('electron');
  return join(app.getPath('userData'), LINE_DIR_NAME);
}

export class PcBacking implements LineBacking {
  readonly id = 'pc';
  readonly kind = 'pc' as const;
  private cachedKey: string | null = null;
  private dbPath: string | null = null;
  private dataDir: string | null = null;
  private runningAt = 0;
  private runningValue: boolean | null = null;

  constructor(private readonly inUse: () => Promise<boolean> = async () => true) {}

  async open(opts: { scan: boolean }): Promise<OpenedDb> {
    const mainEdb = await this.locateDb();
    let key = this.cachedKey;
    if (!key && !opts.scan) {
      const stored = loadStoredLineKey();
      if (!stored || !probeKey(mainEdb, stored)) throw new LineError('NO_KEY_DECRYPTED', 'No key kept from an earlier run opens the LINE database.');
      key = stored;
    }
    key ??= await this.resolveKey(mainEdb);
    this.cachedKey = key;
    const handle = openEncryptedQueryable(mainEdb, key);
    const kept = key;
    return {
      handle,
      dbPath: mainEdb,
      dataDir: this.dataDir,
      reopen: () => openEncryptedQueryable(mainEdb, kept),
      release: async () => handle.close(),
    };
  }

  forget(): void {
    this.cachedKey = null;
  }

  async tokens(): Promise<string[]> {
    await this.allowed();
    return extractAccessTokens();
  }

  coreSource(): NativeSourceFields {
    return {};
  }

  async status(cached: () => Promise<LineReader | null>): Promise<LineStatusReport> {
    const mainEdb = await this.locateDb();
    const files = statDbFiles(mainEdb);
    const running = await this.running();
    const reader = await cached();
    return buildStatus({ dbPath: mainEdb, files, running, span: reader ? reader.status() : null });
  }

  async stoppedNotes(): Promise<string[]> {
    return stoppedNote(await this.running(), () => (this.dbPath ? statDbFiles(this.dbPath) : null));
  }

  sendStoreDir(): Promise<string> {
    return lineUserDataDir();
  }

  databasePath(): string | null {
    return this.dbPath;
  }

  private async running(): Promise<boolean | null> {
    if (Date.now() - this.runningAt < RUNNING_TTL_MS) return this.runningValue;
    this.runningValue = await lineRunning();
    this.runningAt = Date.now();
    return this.runningValue;
  }

  async allowed(): Promise<void> {
    if (!(await this.inUse())) throw linePcOffError();
  }

  private async locateDb(): Promise<string> {
    await this.allowed();
    const loc = await locateLinePaths();
    if (!loc.keyExtractionSupported) {
      throw new LineError('UNSUPPORTED_PLATFORM', 'Reading LINE messages is only available on Windows.');
    }
    if (!loc.mainEdb) throw new LineError('DB_NOT_FOUND', 'LINE message database (.edb) not found.');
    preflightDbAccess(loc.mainEdb);
    this.dbPath = loc.mainEdb;
    this.dataDir = loc.dataDir;
    return loc.mainEdb;
  }

  private async resolveKey(dbPath: string): Promise<string> {
    const stored = loadStoredLineKey();
    if (stored && probeKey(dbPath, stored)) return stored;
    if (stored) await forgetStoredLineKey();
    const scanned = await extractLineKey(dbPath, probeKey);
    await rememberLineKey(scanned);
    return scanned;
  }
}
