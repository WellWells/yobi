import type { BotPlatform } from '../../shared/types';
import { config, saveConfig } from '../config';
import type { Config } from '../config';
import { sendLog } from '../helpers';

const BOT_LOG_NAMES: Readonly<Record<BotPlatform, string>> = {
  telegram: 'Telegram bot', line: 'LINE bot', discord: 'discord', slack: 'slack', lineSelf: 'lineSelf',
};

export type BotSwitchResult = { ok: true } | { ok: false; message: string };

export async function applyBotEnabled(
  platform: BotPlatform,
  enabled: unknown,
  runtime: { syncWithConfig: () => Promise<void> } | null,
): Promise<BotSwitchResult> {
  const on = Boolean(enabled);
  config[platform].enabled = on;
  saveConfig({ [platform]: config[platform] } as Partial<Config>);
  try {
    await runtime?.syncWithConfig();
    sendLog(`${BOT_LOG_NAMES[platform]} ${on ? 'enabled' : 'disabled'}`);
    return { ok: true };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    sendLog(`⚠️ ${BOT_LOG_NAMES[platform]} could not be ${on ? 'enabled' : 'disabled'}: ${message}`);
    return { ok: false, message };
  }
}
