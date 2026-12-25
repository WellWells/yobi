import { FlowUserError } from '../userError';

export function lines(text: string): string[] {
  return text.split(/\r?\n/).map((line) => line.trim());
}

export function attachmentAllowlist(config: Record<string, string>): string[] {
  try {
    const parsed: unknown = JSON.parse(config.__attachmentAllowlist ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export function nothingToSend(): FlowUserError {
  return new FlowUserError('flow.error.requiredBotMessage', {}, 'The bot step has no message and no attachment, so nothing was sent');
}
