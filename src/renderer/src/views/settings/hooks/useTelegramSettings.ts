import { useCallback, useEffect, useRef, useState } from 'react';
import { telegramApi, clipboardApi } from '../../../api/electronApi';
import { copyToClipboard } from '../../../hooks/useCopyFeedback';

import type { BotLlmDirectConfig, TelegramSettingsSnapshot } from '../../../../../shared/types';

export function useTelegramSettings() {
  const [telegramSettings, setTelegramSettings] = useState<TelegramSettingsSnapshot | null>(null);
  const [telegramTokenInput, setTelegramTokenInput] = useState('');
  const [telegramBusy, setTelegramBusy] = useState(false);
  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const telegramSettingsRef = useRef<TelegramSettingsSnapshot | null>(null);
  telegramSettingsRef.current = telegramSettings;

  const loadTelegramSettings = useCallback(async () => {
    const snapshot = await telegramApi.getSettings();
    setTelegramSettings(snapshot);
  }, []);

  const runBusy = useCallback(async (action: () => Promise<void>) => {
    setTelegramBusy(true);
    try {
      await action();
    } finally {
      setTelegramBusy(false);
    }
  }, []);

  const refreshTelegramSettings = useCallback(async () => {
    if (refreshInFlightRef.current) {
      await refreshInFlightRef.current;
      return;
    }
    const task = loadTelegramSettings().finally(() => {
      refreshInFlightRef.current = null;
    });
    refreshInFlightRef.current = task;
    await task;
  }, [loadTelegramSettings]);

  useEffect(() => {
    void refreshTelegramSettings();
    const unsub = telegramApi.onRuntime((runtime) => {
      setTelegramSettings((prev) => {
        if (!prev) return prev;
        return { ...prev, runtime };
      });
      void refreshTelegramSettings();
    });
    return unsub;
  }, [refreshTelegramSettings]);

  const handleToggleTelegramEnabled = useCallback(async () => {
    const snapshot = telegramSettingsRef.current;
    if (!snapshot) return;
    await runBusy(async () => {
      await telegramApi.updateEnabled(!snapshot.enabled);
      await loadTelegramSettings();
    });
  }, [runBusy, loadTelegramSettings]);

  const handleToggleTelegramGroupCommands = useCallback(async () => {
    const snapshot = telegramSettingsRef.current;
    if (!snapshot) return;
    await runBusy(async () => {
      await telegramApi.updateAllowGroupCommands(!snapshot.allowGroupCommands);
      await loadTelegramSettings();
    });
  }, [runBusy, loadTelegramSettings]);

  const handleToggleTelegramReplaceLinkMessage = useCallback(async () => {
    const snapshot = telegramSettingsRef.current;
    if (!snapshot) return;
    await runBusy(async () => {
      await telegramApi.updateReplaceLinkMessage(!snapshot.replaceLinkMessage);
      await loadTelegramSettings();
    });
  }, [runBusy, loadTelegramSettings]);

  const handleUpdateTelegramLlmDirect = useCallback(async (patch: Partial<BotLlmDirectConfig>) => {
    const current = telegramSettingsRef.current?.llmDirect;
    if (!current) return;
    await runBusy(async () => {
      await telegramApi.updateLlmDirect({ ...current, ...patch });
      await loadTelegramSettings();
    });
  }, [runBusy, loadTelegramSettings]);

  const handleSaveTelegramToken = useCallback(async () => {
    await runBusy(async () => {
      const result = await telegramApi.updateToken(telegramTokenInput);
      await loadTelegramSettings();
      if (result.ok) setTelegramTokenInput('');
    });
  }, [runBusy, telegramTokenInput, loadTelegramSettings]);

  const handleGeneratePairingCode = useCallback(async () => {
    await runBusy(async () => {
      await telegramApi.generatePairingCode();
      await loadTelegramSettings();
    });
  }, [runBusy, loadTelegramSettings]);

  const handleRevokePairingCode = useCallback(async (code: string) => {
    await runBusy(async () => {
      await telegramApi.revokePairingCode(code);
      await loadTelegramSettings();
    });
  }, [runBusy, loadTelegramSettings]);

  const handleCopyPairingCode = useCallback(async (code: string) => {
    await copyToClipboard(code);
  }, []);

  const buildTelegramStartUrl = useCallback((code: string): string | null => {
    const rawUsername = telegramSettings?.runtime.botUsername ?? '';
    const username = rawUsername.replace(/^@/, '').trim();
    if (!username) return null;
    return `https://t.me/${username}?start=${encodeURIComponent(code)}`;
  }, [telegramSettings?.runtime.botUsername]);

  const handleCopyTelegramStartUrl = useCallback(async (code: string) => {
    const url = buildTelegramStartUrl(code);
    if (!url) return;
    await copyToClipboard(url);
  }, [buildTelegramStartUrl]);

  const handleOpenTelegramStart = useCallback(async (code: string) => {
    const url = buildTelegramStartUrl(code);
    if (!url) return;
    await clipboardApi.openExternalUrl(url);
  }, [buildTelegramStartUrl]);

  const handleUnpairTelegramUser = useCallback(async (userId: number) => {
    await runBusy(async () => {
      await telegramApi.unpairUser(userId);
      await loadTelegramSettings();
    });
  }, [runBusy, loadTelegramSettings]);

  const handleForgetTelegramChannel = useCallback(async (chatId: number) => {
    await runBusy(async () => {
      await telegramApi.forgetChannel(chatId);
      await loadTelegramSettings();
    });
  }, [runBusy, loadTelegramSettings]);

  return {
    telegramSettings,
    telegramTokenInput,
    setTelegramTokenInput,
    telegramBusy,
    loadTelegramSettings,
    handleToggleTelegramEnabled,
    handleToggleTelegramGroupCommands,
    handleToggleTelegramReplaceLinkMessage,
    handleUpdateTelegramLlmDirect,
    handleSaveTelegramToken,
    handleGeneratePairingCode,
    handleRevokePairingCode,
    handleCopyPairingCode,
    handleCopyTelegramStartUrl,
    handleOpenTelegramStart,
    handleUnpairTelegramUser,
    handleForgetTelegramChannel,
  };
}
