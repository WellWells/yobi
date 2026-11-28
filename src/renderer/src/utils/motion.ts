/**
 * True when the system asks for reduced motion (Windows "Animation effects" off, the default over
 * Remote Desktop; macOS "Reduce motion").
 */
export function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/**
 * The `behavior` for a programmatic scroll: a smooth glide, or an instant jump when the system
 * asks for reduced motion. Every smooth scroll in the renderer goes through this.
 */
export function scrollBehavior(): ScrollBehavior {
  return prefersReducedMotion() ? 'auto' : 'smooth';
}
