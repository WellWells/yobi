import { AsyncLocalStorage } from 'node:async_hooks';

export interface WebCaller {
  keyId: string;
  device: string;
  saveAs: (suggested: string) => Promise<string>;
  send: (channel: string, args: unknown[], keep?: string) => void;
  forget: (keep: string) => void;
  toPage?: (channel: string, args: unknown[]) => void;
  nearby?: boolean;
}

const calls = new AsyncLocalStorage<WebCaller>();

export function currentWebCaller(): WebCaller | undefined {
  return calls.getStore();
}

export function readsWholeDisk(): boolean {
  const caller = calls.getStore();
  return !caller || caller.nearby === true;
}

export function asWebCaller<T>(caller: WebCaller, work: () => T): T {
  return calls.run(caller, work);
}
