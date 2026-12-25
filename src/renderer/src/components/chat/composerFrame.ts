import type React from 'react';
import { worksByFinger } from '../../utils/touch';

export const SHELL_COLOR = 'var(--mantine-color-pink-6)';

const FRAME_TRANSITION = 'border-color 0.15s ease';

const SHELL_TINT = {
  rest: SHELL_COLOR,
  focus: 'var(--mantine-color-pink-4)',
} as const;

const TEMPORARY_TINT = {
  rest: 'var(--mantine-color-violet-6)',
  focus: 'var(--mantine-color-violet-4)',
} as const;

export function composerFrameStyle({ temporary, shell, focused }: {
  temporary: boolean;
  shell: boolean;
  focused: boolean;
}): React.CSSProperties {
  const tint = shell ? SHELL_TINT : temporary ? TEMPORARY_TINT : null;
  if (!tint) {
    return {
      borderColor: focused ? 'color-mix(in srgb, var(--mantine-color-border-hover) 55%, var(--mantine-color-default-border))' : 'var(--mantine-color-default-border)',
      transition: FRAME_TRANSITION,
      cursor: 'text',
    };
  }
  return {
    ...(temporary ? {
      borderStyle: 'dashed',
      background: 'color-mix(in srgb, var(--mantine-color-default) 82%, transparent)',
    } : {}),
    borderColor: focused ? tint.focus : tint.rest,
    transition: FRAME_TRANSITION,
    cursor: 'text',
  };
}

export function frameClickFocusesPrompt(event: { detail: number }): boolean {
  return event.detail > 0 && !worksByFinger();
}
