import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { secretApi } from '../api/electronApi';
import { SECRET_SCOPE_META } from '../../../shared/types';
import type { SecretFailure, SecretKeyState, SecretScope } from '../../../shared/types';

interface SecretHealthState {
  keyState: SecretKeyState;
  encryptionAvailable: boolean;
  failures: SecretFailure[];
  initialize: () => void;
}

let listenersInitialized = false;
let listenerCleanup: (() => void) | null = null;

export const useSecretHealthStore = create<SecretHealthState>((set) => ({
  keyState: 'unknown',
  encryptionAvailable: true,
  failures: [],

  initialize: () => {
    if (listenersInitialized) return;
    listenersInitialized = true;

    listenerCleanup = secretApi.onChanged((health) => set(health));
    void secretApi.getHealth().then(set).catch(() => {});
  },
}));

export function secretFailureCategory(): string {
  const [failure] = useSecretHealthStore.getState().failures;
  return failure ? SECRET_SCOPE_META[failure.scope].category : 'accounts';
}

export function useSecretFailures(...scopes: SecretScope[]): SecretFailure[] {
  return useSecretHealthStore(
    useShallow((state) => state.failures.filter((failure) => scopes.includes(failure.scope))),
  );
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    listenerCleanup?.();
    listenerCleanup = null;
    listenersInitialized = false;
  });
}
