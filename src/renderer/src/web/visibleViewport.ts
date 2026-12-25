const KEYBOARD_MIN_PX = 120;

export function followVisibleViewport(root: HTMLElement = document.documentElement): void {
  const viewport = window.visualViewport;
  if (!viewport) return;
  const fit = (): void => {
    const { scale, height, offsetTop, pageTop } = viewport;
    const keyboard = window.innerHeight - height > KEYBOARD_MIN_PX;
    if (scale > 1.01) return;
    root.style.setProperty('--app-height', `${height}px`);
    root.style.setProperty('--app-top', `${offsetTop}px`);
    root.style.setProperty('--app-page-top', `${pageTop}px`);
    root.toggleAttribute('data-keyboard', keyboard);
  };
  for (const told of [viewport, window]) {
    told.addEventListener('resize', fit);
    told.addEventListener('scroll', fit);
  }
  const back = (): void => {
    if (document.visibilityState !== 'visible') return;
    fit();
    requestAnimationFrame(fit);
  };
  window.addEventListener('pageshow', back);
  document.addEventListener('visibilitychange', back);
  fit();
}
