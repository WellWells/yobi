import type { WebContents } from 'electron';

export function pinPageZoom(contents: WebContents): void {
  contents.on('did-navigate', () => {
    if (contents.isDestroyed()) return;
    contents.setZoomMode('default');
    contents.setZoomLevel(0);
    contents.setZoomMode('disabled');
  });
}
