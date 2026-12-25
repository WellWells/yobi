import { truncateByMeasure } from '../chat/conversationContext';

export const RECORDING_TEXT_MAX = 12_000;

const WRITTEN_DOWN = 'Written down from a recording by a speech model: names and numbers in it may be misheard.';

export const GOES_ON = '[It goes on after this, but the rest of it is not here. Say so if the answer depends on it.]';

export function firstPart(text: string, max = RECORDING_TEXT_MAX, measure = (part: string): number => part.length): string {
  if (measure(text) <= max) return text;
  const notice = `\n\n${GOES_ON}`;
  return `${truncateByMeasure(text, max - measure(notice), measure).trimEnd()}${notice}`;
}

export function quotedRecording(said: readonly string[], sentWith = ''): string {
  return firstPart([sentWith.trim(), WRITTEN_DOWN, ...said].filter(Boolean).join('\n\n'));
}
