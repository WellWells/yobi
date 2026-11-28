import type { Readable, Writable } from 'node:stream';

/*
 * The DevTools protocol over `--remote-debugging-pipe`: JSON messages separated by a NUL byte, the
 * browser reading on its fd 3 and writing on its fd 4. No TCP port is opened, so no other program
 * can reach the browser. Chunks are kept as bytes until a NUL arrives, so a message split in the
 * middle of a multi-byte character still decodes.
 */

export interface CdpEvent {
  method: string;
  params: Record<string, unknown>;
  sessionId?: string;
}

/** The browser went away (closed by the user, crashed, or shut down) before it answered. */
export class BrowserClosedError extends Error {
  constructor() {
    super('The browser was closed');
    this.name = 'BrowserClosedError';
  }
}

interface Pending {
  method: string;
  resolve: (value: unknown) => void;
  reject: (err: unknown) => void;
}

export class CdpPipe {
  private seq = 0;
  private readonly pending = new Map<number, Pending>();
  private readonly listeners = new Set<(event: CdpEvent) => void>();
  private chunks: Buffer[] = [];
  private ended = false;
  private markClosed: () => void = () => {};
  /** Settles once the pipe is gone; every request still waiting has been rejected by then. */
  readonly closed: Promise<void>;

  constructor(private readonly toBrowser: Writable, fromBrowser: Readable) {
    this.closed = new Promise((resolve) => { this.markClosed = resolve; });
    fromBrowser.on('data', (data: Buffer) => this.onData(data));
    for (const stream of [fromBrowser, toBrowser]) {
      stream.on('error', () => this.close());
      stream.on('close', () => this.close());
    }
    fromBrowser.on('end', () => this.close());
  }

  get isClosed(): boolean {
    return this.ended;
  }

  send<T = unknown>(method: string, params: object = {}, sessionId?: string): Promise<T> {
    if (this.ended) return Promise.reject(new BrowserClosedError());
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { method, resolve: resolve as (value: unknown) => void, reject });
      this.toBrowser.write(`${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`);
    });
  }

  onEvent(fn: (event: CdpEvent) => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  /** Ends the pipe on this side: waiting requests reject with `BrowserClosedError`. */
  close(): void {
    if (this.ended) return;
    this.ended = true;
    for (const { reject } of this.pending.values()) reject(new BrowserClosedError());
    this.pending.clear();
    this.listeners.clear();
    this.markClosed();
  }

  private onData(data: Buffer): void {
    let start = 0;
    for (let at = data.indexOf(0); at !== -1; at = data.indexOf(0, start)) {
      this.chunks.push(data.subarray(start, at));
      const text = Buffer.concat(this.chunks).toString('utf8');
      this.chunks = [];
      start = at + 1;
      this.dispatch(text);
    }
    if (start < data.length) this.chunks.push(data.subarray(start));
  }

  private dispatch(text: string): void {
    let message: { id?: number; result?: unknown; error?: { message?: string }; method?: string; params?: Record<string, unknown>; sessionId?: string };
    try {
      message = JSON.parse(text) as typeof message;
    } catch {
      return;
    }
    if (typeof message.id === 'number') {
      const waiting = this.pending.get(message.id);
      if (!waiting) return;
      this.pending.delete(message.id);
      if (message.error) waiting.reject(new Error(`${waiting.method}: ${message.error.message ?? 'failed'}`));
      else waiting.resolve(message.result ?? {});
      return;
    }
    if (!message.method) return;
    const event: CdpEvent = { method: message.method, params: message.params ?? {}, ...(message.sessionId ? { sessionId: message.sessionId } : {}) };
    for (const fn of [...this.listeners]) fn(event);
  }
}
