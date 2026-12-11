export const ANSWER_SET_ASIDE = 'NOT DELIVERED: the user wrote to you while you were writing this. Read their message below and answer again, taking it into account.';

export function userNotesBlock(notes: readonly string[], answerSetAside: boolean): string {
  return [
    answerSetAside
      ? 'YOUR ANSWER WAS NOT DELIVERED: the user wrote to you while you were writing it. Answer again, taking this into account:'
      : 'THE USER WROTE TO YOU WHILE YOU WORKED (newest last). It comes after the request and wins where the two differ; answer it, change course, or carry on if it changes nothing:',
    ...notes,
  ].join('\n\n');
}

export function noteStepLine(step: number, text: string): string {
  return `[${step}] the user wrote to you: ${text}`;
}
