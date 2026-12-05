import { EMPTY_RECIPIENT_DIRECTORY } from '../../../shared/botRecipients';
import { parseBotPlatform } from '../../../shared/types';
import type { FlowExecutorDeps } from '../types';
import { FlowUserError } from '../userError';

const UNNAMED_LINE_ERRORS: Readonly<Record<string, string>> = {
  'flow.error.lineSelfKeyMissing': 'flow.error.lineSelfKeyMissingUnnamed',
  'flow.error.lineSelfSealingOff': 'flow.error.lineSelfSealingOffUnnamed',
  'flow.error.lineSendChatNotFound': 'flow.error.lineSendChatNotFoundUnnamed',
  'flow.error.lineSendChatAmbiguous': 'flow.error.lineSendChatAmbiguousUnnamed',
  'flow.error.lineSendFailed': 'flow.error.lineSendFailedUnnamed',
  'flow.error.lineSendUncertain': 'flow.error.lineSendUncertainUnnamed',
} as const;

export function namedLineError(key: string, name: string, english: string): FlowUserError {
  const unnamed = UNNAMED_LINE_ERRORS[key];
  return name || !unnamed ? new FlowUserError(key, { name }, english) : new FlowUserError(unnamed, {}, english);
}

export async function unnamedForOthers(err: unknown, config: Record<string, string>, deps: FlowExecutorDeps): Promise<unknown> {
  if (!(err instanceof FlowUserError)) return err;
  const unnamed = UNNAMED_LINE_ERRORS[err.key];
  const asker = (config.__triggerUserId ?? '').trim();
  if (!unnamed || !asker) return err;
  const platform = parseBotPlatform(config.__triggerPlatform);
  const directory = deps.getBotRecipients ? await deps.getBotRecipients().catch(() => EMPTY_RECIPIENT_DIRECTORY) : EMPTY_RECIPIENT_DIRECTORY;
  if (directory.entries.some((entry) => entry.self && entry.platform === platform && entry.id === asker)) return err;
  return new FlowUserError(unnamed, {}, err.message);
}
