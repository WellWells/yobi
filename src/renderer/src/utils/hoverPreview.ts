import type React from 'react';

interface PreviewHandlers {
  onPointerEnter: React.PointerEventHandler<HTMLElement>;
  onFocus: React.FocusEventHandler<HTMLElement>;
}

export function previewOn(show: () => void): PreviewHandlers {
  return {
    onPointerEnter: (event) => { if (event.pointerType === 'mouse') show(); },
    onFocus: (event) => { if (event.currentTarget.matches(':focus-visible')) show(); },
  };
}
