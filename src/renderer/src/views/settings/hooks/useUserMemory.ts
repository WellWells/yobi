import { useCallback, useEffect, useState } from 'react';
import { userMemoryApi } from '../../../api/electronApi';
import { useUserMemoryStore } from '../../../store/userMemoryStore';
import type { MemoryEditFailure, MemoryEditResult, BotSelfChange, UserMemoryEntry, UserMemorySnapshot } from '../../../../../shared/userMemory';

export type MemoryFormTarget = Pick<UserMemoryEntry, 'id' | 'text'> | null;

function entryIn(snapshot: UserMemorySnapshot, id: string): UserMemoryEntry | null {
  return snapshot.entries.find((entry) => entry.id === id) ?? null;
}

export function useUserMemory() {
  const snapshot = useUserMemoryStore((s) => s.snapshot);
  const apply = useUserMemoryStore((s) => s.apply);
  const [formTarget, setFormTarget] = useState<MemoryFormTarget>(null);
  const [error, setError] = useState<MemoryEditFailure | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    useUserMemoryStore.getState().initialize();
  }, []);

  const run = useCallback(async (action: () => Promise<MemoryEditResult>): Promise<MemoryEditResult> => {
    setBusy(true);
    try {
      const result = await action();
      apply(result.snapshot);
      return result;
    } finally {
      setBusy(false);
    }
  }, [apply]);

  const openForm = useCallback((target: MemoryFormTarget) => {
    setError(null);
    setFormTarget((current) => (current?.id === target?.id ? null : target));
  }, []);

  const save = useCallback(async (text: string): Promise<void> => {
    const target = formTarget;
    if (!target) return;
    const result = await run(() => userMemoryApi.update(target.id, text, target.text));
    setError(result.ok ? null : result.reason);
    setFormTarget(result.ok ? null : entryIn(result.snapshot, target.id));
  }, [formTarget, run]);

  const add = useCallback(async (text: string): Promise<MemoryEditFailure | null> => {
    const result = await userMemoryApi.add(text);
    apply(result.snapshot);
    return result.ok ? null : result.reason;
  }, [apply]);

  const remove = useCallback(async (entry: UserMemoryEntry): Promise<UserMemoryEntry | null> => {
    const result = await run(() => userMemoryApi.remove(entry.id, entry.text));
    if (!result.ok) return entryIn(result.snapshot, entry.id);
    setFormTarget((current) => (current?.id === entry.id ? null : current));
    return null;
  }, [run]);

  const clearAll = useCallback(async (): Promise<void> => {
    apply(await userMemoryApi.clear());
    setFormTarget(null);
  }, [apply]);

  const setEnabled = useCallback(async (enabled: boolean): Promise<void> => {
    apply(await userMemoryApi.setEnabled(enabled));
  }, [apply]);

  const setBotSelf = useCallback(async (change: BotSelfChange): Promise<void> => {
    apply(await userMemoryApi.setBotSelf(change));
  }, [apply]);

  return { snapshot, formTarget, error, busy, openForm, save, add, remove, clearAll, setEnabled, setBotSelf };
}
