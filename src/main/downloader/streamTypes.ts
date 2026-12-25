export interface ByteRange {
  offset: number;
  length: number;
}

export interface SegmentRef {
  url: string;
  range?: ByteRange;
  pieceBytes?: number;
}

export interface SegmentPlan {
  segments: SegmentRef[];
  durationS: number;
}

export function progressivePlan(url: string, durationS = 0, pieceBytes?: number): SegmentPlan {
  return { segments: [{ url, ...(pieceBytes ? { pieceBytes } : {}) }], durationS };
}

export function planExactBytes(plan: SegmentPlan): number | null {
  if (plan.segments.length === 0) return null;
  let total = 0;
  for (const segment of plan.segments) {
    if (!segment.range) return null;
    total += segment.range.length;
  }
  return total;
}

export class ProtectedStreamError extends Error {
  constructor(readonly scheme: string) {
    super(`The stream is protected (${scheme})`);
    this.name = 'ProtectedStreamError';
  }
}

export class StreamFormatError extends Error {
  constructor(message: string, readonly live = false) {
    super(message);
    this.name = 'StreamFormatError';
  }
}

export class StreamHttpError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'StreamHttpError';
  }
}

export class StreamRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StreamRefusedError';
  }
}

export interface FetchLimit {
  bytes: number;
  disk: boolean;
}

export class StreamTooLargeError extends Error {
  readonly limitBytes: number;
  readonly disk: boolean;

  constructor(limit: FetchLimit, readonly receivedBytes: number, message?: string) {
    super(message ?? `Received ${receivedBytes} bytes, over the ${limit.bytes} this download may take`);
    this.name = 'StreamTooLargeError';
    this.limitBytes = limit.bytes;
    this.disk = limit.disk;
  }
}

export function streamAbortError(label: string): Error {
  const err = new Error(`${label} download stopped`);
  err.name = 'AbortError';
  return err;
}
