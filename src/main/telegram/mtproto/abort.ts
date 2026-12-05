import { raceAbort } from '../../promiseRace';

export function abortReason(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  if (reason instanceof Error) return reason;
  return new DOMException('The upload was stopped', 'AbortError');
}

export function untilAborted<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  return raceAbort(work, signal, abortReason);
}
