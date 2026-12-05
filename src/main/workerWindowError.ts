export const WORKER_WINDOW_UNAVAILABLE = 'Worker window unavailable';

export function workerWindowUnavailable(): Error {
  return new Error(WORKER_WINDOW_UNAVAILABLE);
}
