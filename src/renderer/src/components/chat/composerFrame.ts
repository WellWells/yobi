import type React from 'react';

export const SHELL_COLOR = 'var(--mantine-color-pink-6)';

const FRAME_TRANSITION = 'border-color 0.15s ease, box-shadow 0.15s ease';

const SHELL_TINT = {
  rest: SHELL_COLOR,
  focus: 'var(--mantine-color-pink-4)',
  ring: 'color-mix(in srgb, var(--mantine-color-pink-5) 25%, transparent)',
} as const;

const TEMPORARY_TINT = {
  rest: 'var(--mantine-color-violet-6)',
  focus: 'var(--mantine-color-violet-4)',
  ring: 'color-mix(in srgb, var(--mantine-color-violet-5) 25%, transparent)',
} as const;

export function composerFrameStyle({ temporary, shell, focused }: {
  temporary: boolean;
  shell: boolean;
  focused: boolean;
}): React.CSSProperties {
  const tint = shell ? SHELL_TINT : temporary ? TEMPORARY_TINT : null;
  if (!tint) {
    return {
      borderColor: focused ? 'var(--mantine-color-accent)' : 'var(--mantine-color-default-border)',
      boxShadow: focused ? '0 0 0 2px var(--mantine-color-accent-dim)' : 'none',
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
    boxShadow: focused ? `0 0 0 2px ${tint.ring}` : 'none',
    transition: FRAME_TRANSITION,
    cursor: 'text',
  };
}

export function frameClickFocusesPrompt(event: { detail: number }): boolean {
  return event.detail > 0;
}
