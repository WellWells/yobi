import type { TriggerConfig } from './types';

export function flowBotCommand(triggers: readonly (TriggerConfig | undefined)[]): string {
  const trigger = triggers.find((t) => t?.type === 'bot' && (t.botCommand ?? '').trim());
  return (trigger?.botCommand ?? '').trim().replace(/^\//, '');
}
