import React, { useCallback, useRef, useState } from 'react';
import { Group } from '@mantine/core';
import { useMergedRef } from '@mantine/hooks';
import type { AiNameSource } from '../../../shared/aiName';
import { AppTextInput } from './AppTextInput';
import { AiNameButton, useAiName } from './AiNameButton';
import { isAiNameTarget, renameKeyAction } from './renameKeys';
import type { RenameMode } from './renameKeys';

type AppTextInputProps = React.ComponentProps<typeof AppTextInput>;

interface RenameInputProps extends Omit<AppTextInputProps, 'value' | 'onChange' | 'error' | 'rightSection'> {
  value: string;
  onChange: (value: string) => void;
  ai: AiNameSource | (() => AiNameSource | null) | null;
  onCommit?: () => void;
  onCancel?: () => void;
  commitOnBlur?: boolean;
  mode?: RenameMode;
  suffix?: React.ReactNode;
}

export const RenameInput = React.forwardRef<HTMLInputElement, RenameInputProps>(({
  value, onChange, ai, onCommit, onCancel, commitOnBlur = false, mode = 'rename', suffix,
  onKeyDown, onBlur, ...rest
}, ref) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const mergedRef = useMergedRef(ref, inputRef);
  const [error, setError] = useState<string | null>(null);

  const onName = useCallback((name: string) => {
    setError(null);
    onChange(name);
    const active = document.activeElement;
    const stillHere = !active || active === document.body || active === inputRef.current || isAiNameTarget(active);
    if (!stillHere) return;
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  }, [onChange]);
  const naming = useAiName(onName, setError);

  const commit = (): void => {
    naming.cancel();
    onCommit?.();
  };

  const onMenuClose = (): void => {
    requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input || document.activeElement === input) return;
      const active = document.activeElement;
      if (!active || active === document.body || isAiNameTarget(active)) {
        input.focus();
        return;
      }
      if (commitOnBlur) commit();
    });
  };

  const button = (
    <AiNameButton
      busy={naming.busy}
      disabled={ai === null}
      onPick={(providerUrl) => {
        const source = typeof ai === 'function' ? ai() : ai;
        if (!source) return;
        setError(null);
        naming.start(providerUrl, source);
      }}
      onCancel={naming.cancel}
      onMenuClose={onMenuClose}
    />
  );

  return (
    <AppTextInput
      ref={mergedRef}
      {...rest}
      value={value}
      error={error}
      onChange={(event) => {
        const next = event.currentTarget.value;
        naming.cancel();
        setError(null);
        onChange(next);
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (event.defaultPrevented) return;
        const action = renameKeyAction(event.nativeEvent, mode);
        if (action === 'commit') {
          event.preventDefault();
          commit();
        } else if (action === 'cancel' && (naming.busy || onCancel)) {
          event.preventDefault();
          event.stopPropagation();
          if (naming.busy) naming.cancel();
          else onCancel?.();
        }
      }}
      onBlur={(event) => {
        onBlur?.(event);
        if (!commitOnBlur || isAiNameTarget(event.relatedTarget)) return;
        commit();
      }}
      rightSectionPointerEvents="all"
      rightSection={suffix ? <Group gap={4} wrap="nowrap">{suffix}{button}</Group> : button}
    />
  );
});

RenameInput.displayName = 'RenameInput';
