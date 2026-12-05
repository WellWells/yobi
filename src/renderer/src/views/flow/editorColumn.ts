import type { CSSProperties } from 'react';

export const EDITOR_COLUMN = 560;
export const EDITOR_COLUMN_WIDE = 720;
export const EDITOR_WIDE_MIN_WIDTH = 1240;

export function editorColumnWidth(wide: boolean): number {
  return wide ? EDITOR_COLUMN_WIDE : EDITOR_COLUMN;
}

export const STEP_FORM_CONTAINER: CSSProperties = { containerType: 'inline-size', containerName: 'step-form' };
