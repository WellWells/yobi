import { SOCKET_BOT_SECRET_FIELDS } from '../shared/types';
import type { SocketBotPlatform } from '../shared/types';
import type { Config, StoredConfig } from './configTypes';

type SecretRecord = Record<string, string>;

export function socketSecrets(platform: SocketBotPlatform): readonly string[] {
  return SOCKET_BOT_SECRET_FIELDS[platform];
}

export function storedSocketSection(stored: StoredConfig | undefined, platform: SocketBotPlatform): SecretRecord {
  return ((stored?.[platform] ?? {}) as unknown) as SecretRecord;
}

export function liveSocketSection(target: Config, platform: SocketBotPlatform): SecretRecord {
  return (target[platform] as unknown) as SecretRecord;
}

export function sameByokHost(a: { baseUrl?: string }, b: { baseUrl?: string }): boolean {
  const host = (url = ''): string => (URL.canParse(url) ? new URL(url).origin : url.trim());
  return host(a.baseUrl) === host(b.baseUrl);
}
