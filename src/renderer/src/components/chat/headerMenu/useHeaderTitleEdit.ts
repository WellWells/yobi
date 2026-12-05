import { useCallback, useEffect, useRef, useState } from 'react';
import { headerTitleToWrite } from './headerMenuModel';

export interface HeaderTitleEditOptions {
  path: string | null;
  title: string;
  writeTitle: (path: string, title: string) => Promise<void> | void;
}

export interface HeaderTitleEdit {
  editing: boolean;
  value: string;
  setValue: (value: string) => void;
  start: () => void;
  commit: () => void;
  cancel: () => void;
}

export function useHeaderTitleEdit({ path, title, writeTitle }: HeaderTitleEditOptions): HeaderTitleEdit {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const startedRef = useRef<{ path: string; title: string } | null>(null);

  useEffect(() => {
    startedRef.current = null;
    setEditing(false);
    setValue('');
  }, [path]);

  const start = useCallback(() => {
    if (!path) return;
    startedRef.current = { path, title };
    setValue(title);
    setEditing(true);
  }, [path, title]);

  const cancel = useCallback(() => {
    startedRef.current = null;
    setEditing(false);
  }, []);

  const commit = useCallback(() => {
    const started = startedRef.current;
    startedRef.current = null;
    setEditing(false);
    if (!started || started.path !== path) return;
    const next = headerTitleToWrite(value, started.title);
    if (next === null) return;
    void writeTitle(started.path, next);
  }, [path, value, writeTitle]);

  return { editing, value, setValue, start, commit, cancel };
}
