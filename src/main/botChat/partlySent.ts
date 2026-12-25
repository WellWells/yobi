const partly = new WeakSet<object>();

export const NOTHING_SENT = 'Nothing was sent. ';

export function markPartlySent<T>(err: T): T {
  if (err && typeof err === 'object') partly.add(err);
  return err;
}

export function wasPartlySent(err: unknown): boolean {
  return !!err && typeof err === 'object' && partly.has(err);
}

export class CutOffError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = 'CutOffError';
  }
}

export async function untilAnswered<T>(step: Promise<T>, signal?: AbortSignal): Promise<T> {
  try {
    return await step;
  } catch (err: unknown) {
    throw signal?.aborted ? new CutOffError(err) : err;
  }
}

const unsent = new WeakSet<object>();

export async function beforeSending<T>(step: Promise<T>): Promise<T> {
  try {
    return await step;
  } catch (err: unknown) {
    if (err && typeof err === 'object') unsent.add(err);
    throw err;
  }
}

export function wasNeverSent(err: unknown): boolean {
  return !!err && typeof err === 'object' && unsent.has(err);
}

export async function sendPieces<T>(pieces: readonly T[], send: (piece: T, index: number) => Promise<void>): Promise<void> {
  for (const [index, piece] of pieces.entries()) {
    try {
      await send(piece, index);
    } catch (err: unknown) {
      throw index > 0 ? markPartlySent(err) : err;
    }
  }
}
