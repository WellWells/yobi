import type { MenuProps } from '@mantine/core';

const MODEL_MENU_EDGE_GAP = 8;
export const MODEL_MENU_MIN_HEIGHT = 160;

export function modelMenuMaxHeight(availableHeight: number): number {
  return Math.max(MODEL_MENU_MIN_HEIGHT, Math.floor(availableHeight));
}

export const MODEL_MENU_MIDDLEWARES: NonNullable<MenuProps['middlewares']> = {
  flip: { fallbackStrategy: 'bestFit' },
  shift: true,
  size: {
    padding: MODEL_MENU_EDGE_GAP,
    apply: ({ availableHeight, elements }) => {
      elements.floating.style.maxHeight = `${modelMenuMaxHeight(availableHeight)}px`;
    },
  },
};
