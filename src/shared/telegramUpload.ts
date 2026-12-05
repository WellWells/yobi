export function parseTelegramApiId(text: string): number {
  const trimmed = text.trim();
  if (!/^\d{1,12}$/.test(trimmed)) return 0;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

export function isTelegramApiHash(text: string): boolean {
  return /^[0-9a-f]{32}$/i.test(text.trim());
}

export interface TelegramLargeUploadSnapshot {
  apiId: number;
  hasApiHash: boolean;
  apiHashPreview: string;
}

export interface TelegramLargeUploadInput {
  apiId: string;
  apiHash: string;
}

export interface TelegramLargeUploadResult {
  ok: boolean;
  botUsername?: string;
  message?: string;
}
