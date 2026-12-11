const unanswered = new WeakSet<object>();

export function markUnanswered(request: object): void {
  unanswered.add(request);
}

export function wentUnanswered(request: object): boolean {
  return unanswered.has(request);
}

export const UNANSWERED_CHANGE = 'ERROR: Nothing was sent: the confirmation went unanswered, so the user neither approved nor declined it. Do not retry it now — tell the user it was not made and that it needs their answer, and finish.';

const redirected = new WeakSet<object>();

export function markRedirected(request: object): void {
  redirected.add(request);
}

export function wentRedirected(request: object): boolean {
  return redirected.has(request);
}

export const REDIRECTED_CHANGE = 'ERROR: Not run yet: instead of answering the confirmation, the user wrote to you (their message follows). Answer it or adjust to it; if they still want this change, propose it again, changed to fit what they said.';
