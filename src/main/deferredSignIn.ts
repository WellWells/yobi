import { AsyncLocalStorage } from 'node:async_hooks';

type SignInPrompt = () => Promise<void>;

const scopes = new AsyncLocalStorage<SignInPrompt[]>();

export interface DeferredSignInResult<T> {
  value: T;
  prompts: SignInPrompt[];
}

export async function withDeferredSignIn<T>(fn: () => Promise<T>): Promise<DeferredSignInResult<T>> {
  const prompts: SignInPrompt[] = [];
  const value = await scopes.run(prompts, fn);
  return { value, prompts };
}

export function deferSignInPrompt(prompt: SignInPrompt): boolean {
  const held = scopes.getStore();
  if (!held) return false;
  held.push(prompt);
  return true;
}
