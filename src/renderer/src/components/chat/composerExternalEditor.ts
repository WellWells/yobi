import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEventLike } from '../../../../shared/shortcuts';
import type { ComposerEditorEventPayload } from '../../../../shared/types';
import { composerEditorApi } from '../../api/electronApi';
import { matchesShortcut } from '../../store/shortcutStore';

export function wantsExternalEditor(event: KeyboardEventLike): boolean {
  return matchesShortcut(event, 'chat.externalEditor');
}

export function replaceAllText(field: HTMLTextAreaElement, text: string): boolean {
  if (field.value === text) return true;
  if (typeof document.execCommand !== 'function') return false;
  if (document.activeElement !== field) field.focus({ preventScroll: true });
  if (document.activeElement !== field) return false;
  field.select();
  return text ? document.execCommand('insertText', false, text) : document.execCommand('delete');
}

export interface ExternalEditorHandlers {
  onText: (text: string | null, closed: boolean) => void;
  onFailed: () => void;
}

export interface ExternalEditor {
  editing: boolean;
  open: (text: string) => Promise<void>;
  finish: (apply: boolean) => Promise<void>;
}

export function routeEditorEvent(
  event: ComposerEditorEventPayload,
  currentId: string | null,
  handlers: ExternalEditorHandlers,
): 'ignored' | 'open' | 'ended' {
  if (event.id !== currentId) return 'ignored';
  if (event.kind === 'saved') {
    handlers.onText(event.text, false);
    return 'open';
  }
  if (event.kind === 'closed') handlers.onText(event.text, true);
  else handlers.onFailed();
  return 'ended';
}

export function useExternalEditor(handlers: ExternalEditorHandlers): ExternalEditor {
  const [editing, setEditing] = useState(false);
  const idRef = useRef<string | null>(null);
  const openingRef = useRef<symbol | null>(null);
  const savedRef = useRef<string | null>(null);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  const settle = useCallback((id: string | null): void => {
    idRef.current = id;
    setEditing(id !== null);
  }, []);

  const receive = useCallback((text: string | null, closed: boolean): void => {
    if (text !== null) savedRef.current = text;
    handlersRef.current.onText(text, closed);
  }, []);

  useEffect(() => composerEditorApi.onEvent((event) => {
    const route = routeEditorEvent(event, idRef.current, { onText: receive, onFailed: () => handlersRef.current.onFailed() });
    if (route === 'ended') settle(null);
  }), [receive, settle]);

  useEffect(() => () => {
    openingRef.current = null;
    if (idRef.current) void composerEditorApi.finish(idRef.current);
  }, []);

  const finish = useCallback(async (apply: boolean): Promise<void> => {
    const id = idRef.current;
    if (!apply) {
      openingRef.current = null;
      settle(null);
    }
    if (!id) return;
    const text = await composerEditorApi.finish(id);
    if (idRef.current !== id) return;
    settle(null);
    receive(text, true);
  }, [receive, settle]);

  const open = useCallback(async (text: string): Promise<void> => {
    if (openingRef.current) return;
    const press = Symbol('press');
    openingRef.current = press;
    try {
      savedRef.current = null;
      await finish(true);
      if (openingRef.current !== press) return;
      const id = await composerEditorApi.open(savedRef.current ?? text);
      if (openingRef.current !== press) {
        if (id) void composerEditorApi.finish(id);
        return;
      }
      settle(id);
      if (!id) handlersRef.current.onFailed();
    } finally {
      if (openingRef.current === press) openingRef.current = null;
    }
  }, [finish, settle]);

  return { editing, open, finish };
}
