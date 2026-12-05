import React from 'react';
import { Minus, Plus, X } from 'lucide-react';

export const noDrag: React.CSSProperties = { WebkitAppRegion: 'no-drag' };

export const CAPTION_ROW = { 'data-caption-row': '' } as const;
export const CAPTION_RIGHT = 'var(--caption-right, 0px)';
export const CAPTION_LEFT = 'var(--caption-left, 0px)';

export type CaptionEdge = 'left' | 'right' | 'both';

export function captionPad(edge: CaptionEdge | undefined, side: 'left' | 'right', base: number): number | string {
  if (edge !== side && edge !== 'both') return base;
  return `calc(${base}px + ${side === 'left' ? CAPTION_LEFT : CAPTION_RIGHT})`;
}

export const macInactiveColor = 'rgba(140, 140, 140, 0.45)';
export const statusWrapperStyle: React.CSSProperties = { ...noDrag, flexShrink: 0 };

export function doWindowAction(action: 'minimize' | 'maximize' | 'close'): void {
  if (action === 'minimize') { window.electronAPI.minimizeWindow(); return; }
  if (action === 'maximize') { window.electronAPI.maximizeWindow(); return; }
  window.electronAPI.closeWindow();
}

export function getWindowActionTitle(
  t: (k: string) => string,
  action: 'minimize' | 'maximize' | 'close',
  maximized = false,
): string {
  if (action === 'minimize') return t('window.minimize');
  if (action === 'maximize') return t(maximized ? 'window.restore' : 'window.maximize');
  return t('window.close');
}

export const macWindowButtonDefs: Array<{ action: 'close' | 'minimize' | 'maximize'; color: string; icon: React.ReactNode }> = [
  { action: 'close', color: '#ff5f57', icon: <X size={9} strokeWidth={2.3} /> },
  { action: 'minimize', color: '#febc2e', icon: <Minus size={9} strokeWidth={2.3} /> },
  { action: 'maximize', color: '#28c840', icon: <Plus size={9} strokeWidth={2.3} /> },
];

const windowsMaximizeIcon = (
  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
    <rect x="1.25" y="1.25" width="7.5" height="7.5" fill="none" stroke="currentColor" strokeWidth="1.2" shapeRendering="crispEdges" />
  </svg>
);

export type WinBtnAction = 'minimize' | 'maximize' | 'close';

export const winButtonDefs: Array<{ action: WinBtnAction }> = [
  { action: 'minimize' },
  { action: 'maximize' },
  { action: 'close' },
];

const windowsRestoreIcon = (
  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
    <rect x="1.25" y="2.75" width="6" height="6" fill="none" stroke="currentColor" strokeWidth="1.2" shapeRendering="crispEdges" />
    <path d="M3.25 2.75V1.25h5.5v5.5H7.25" fill="none" stroke="currentColor" strokeWidth="1.2" shapeRendering="crispEdges" />
  </svg>
);

export const winButtonIcons: Record<WinBtnAction, React.ReactNode> = {
  minimize: <Minus size={14} strokeWidth={2.1} />,
  maximize: windowsMaximizeIcon,
  close: <X size={14} strokeWidth={2.1} />,
};

export function winButtonIcon(action: WinBtnAction, maximized: boolean): React.ReactNode {
  if (action === 'maximize' && maximized) return windowsRestoreIcon;
  return winButtonIcons[action];
}
