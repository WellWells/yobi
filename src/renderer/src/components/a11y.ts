import type React from 'react';

export const MIN_TARGET_PX = 24;

type VisibleLabel = Exclude<React.ReactNode, undefined | null | boolean>;

export type AccessibleNameProps =
  | { label: VisibleLabel; 'aria-label'?: string; 'aria-labelledby'?: string }
  | { label?: undefined; 'aria-label': string; 'aria-labelledby'?: string }
  | { label?: undefined; 'aria-label'?: string; 'aria-labelledby': string };

export function nameProps(label: string | undefined, fallback: string): AccessibleNameProps {
  return label ? { label } : { 'aria-label': fallback };
}

export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
