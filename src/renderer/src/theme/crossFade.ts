export async function crossFade(update: () => void): Promise<void> {
  if (!document.startViewTransition || document.visibilityState !== 'visible') {
    update();
    return;
  }
  const root = document.documentElement;
  const transition = document.startViewTransition(() => {
    update();
    root.style.viewTransitionName = 'none';
  });
  transition.ready.catch(() => {});
  try {
    await transition.finished;
  } finally {
    root.style.viewTransitionName = '';
  }
}
