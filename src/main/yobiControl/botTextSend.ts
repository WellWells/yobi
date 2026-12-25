import { BOT_PLATFORM_NAMES } from '../../shared/types';
import { sendersUntil } from '../flow/skills/botSenders';
import type { FlowExecutorDeps } from '../flow/types';
import type { SendPlatform } from './yobiSend';

export async function sendTextAsWritten(deps: FlowExecutorDeps, platform: SendPlatform, chatId: string, text: string, signal: AbortSignal): Promise<void> {
  const senders = sendersUntil(deps, signal);
  const send = {
    telegram: senders.sendTelegramMessage && (() => senders.sendTelegramMessage!(Number(chatId), text, { whole: true })),
    line: senders.sendLineMessage && (() => senders.sendLineMessage!(chatId, text)),
    discord: senders.sendSocketBot && (() => senders.sendSocketBot!('discord', chatId, { text, signal })),
    slack: senders.sendSocketBot && (() => senders.sendSocketBot!('slack', chatId, { text, signal })),
  }[platform];
  if (!send) throw new Error(`${BOT_PLATFORM_NAMES[platform]} bot is not running`);
  await send();
}
