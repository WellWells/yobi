import { conversationPathKey } from './conversationPaths';

export type FileQueue = <T>(file: string, work: () => Promise<T>) => Promise<T>;

export function createFileQueue(): FileQueue {
  const tails = new Map<string, Promise<void>>();
  return <T>(file: string, work: () => Promise<T>): Promise<T> => {
    const key = conversationPathKey(file);
    const run = (tails.get(key) ?? Promise.resolve()).then(work);
    const tail = run.then(() => undefined, () => undefined);
    tails.set(key, tail);
    void tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    return run;
  };
}
