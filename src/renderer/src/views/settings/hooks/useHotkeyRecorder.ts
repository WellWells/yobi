import { useCallback, useState } from 'react';
import { settingsApi } from '../../../api/electronApi';
import { useAppStore } from '../../../store/appStore';
import { useExportSettingsStore } from '../../../store/exportSettingsStore';
import { useI18nStore } from '../../../store/i18nStore';
import { defaultMainHotkey, defaultRegionHotkey } from '../../../../../shared/types';
import type { HotkeyBindResult } from '../../../../../shared/types';
import { comboOverlaps, isRegisterableAccelerator } from '../../../../../shared/shortcuts';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import { isMac } from '../../../utils/keyLabels';
import type { ShortcutRowMessage } from './useShortcutSettings';

export const IS_MAC = isMac;

export interface OtherHotkeySlot {
  labelKey: string;
  combo: string;
}

export interface HotkeySlot {
  current: string;
  save: (accelerator: string) => Promise<HotkeyBindResult>;
  onSaved?: (accelerator: string) => void;
  defaultValue: string;
  others: readonly OtherHotkeySlot[];
}

export const OS_HOTKEY_LABEL_KEYS = {
  ask: 'settings.shortcut.global.ask',
  quickExport: 'settings.shortcut.global.quickExport',
  region: 'settings.shortcut.global.regionAsk',
} as const;

export function conflictLabelKey(others: readonly OtherHotkeySlot[], attempted: string): string {
  return (others.find((other) => comboOverlaps(other.combo, attempted, isMac)) ?? others[0])?.labelKey ?? '';
}

export function useHotkeyRecorderCore({ current, save, onSaved, defaultValue, others }: HotkeySlot) {
  const t = useI18nStore((s) => s.t);
  const [status, setStatus] = useState<{ combo: string; result: HotkeyBindResult; attempted: string } | null>(null);

  const commitCombo = useCallback(async (next: string): Promise<HotkeyBindResult> => {
    if (!isRegisterableAccelerator(next)) {
      setStatus({ combo: current, result: 'taken', attempted: next });
      return 'taken';
    }
    const result = await save(next);
    if (result === 'conflict') {
      setStatus({ combo: current, result, attempted: next });
      return result;
    }
    onSaved?.(next);
    setStatus({ combo: next, result, attempted: next });
    return result;
  }, [current, save, onSaved]);

  const restoreDefault = useCallback(async () => {
    await commitCombo(defaultValue);
  }, [commitCombo, defaultValue]);

  const clearStatus = useCallback(() => setStatus(null), []);

  const result = status && status.combo === current ? status.result : 'ok';
  let message: ShortcutRowMessage | null = null;
  if (result === 'conflict' && status) {
    message = {
      level: 'refuse',
      text: fillTemplate(t('settings.shortcut.collision.sameScope'), { name: t(conflictLabelKey(others, status.attempted)) }),
    };
  } else if (result === 'taken') {
    message = { level: 'warn', text: t('settings.hotkey.taken') };
  }

  return {
    currentHotkey: current,
    defaultValue,
    modified: !comboOverlaps(current, defaultValue, isMac),
    message,
    commitCombo,
    restoreDefault,
    clearStatus,
  };
}

export type HotkeyRecorder = ReturnType<typeof useHotkeyRecorderCore>;

export function useHotkeyRecorder(): HotkeyRecorder {
  const current = useAppStore((s) => s.hotkey);
  const setHotkey = useAppStore((s) => s.setHotkey);
  const quickExport = useExportSettingsStore((s) => s.quick.hotkey);
  const region = useAppStore((s) => s.regionHotkey);
  return useHotkeyRecorderCore({
    current,
    save: settingsApi.updateHotkey,
    onSaved: setHotkey,
    defaultValue: defaultMainHotkey(IS_MAC),
    others: [
      { labelKey: OS_HOTKEY_LABEL_KEYS.quickExport, combo: quickExport },
      { labelKey: OS_HOTKEY_LABEL_KEYS.region, combo: region },
    ],
  });
}

export function useRegionHotkeyRecorder(): HotkeyRecorder {
  const current = useAppStore((s) => s.regionHotkey);
  const setRegionHotkey = useAppStore((s) => s.setRegionHotkey);
  const ask = useAppStore((s) => s.hotkey);
  const quickExport = useExportSettingsStore((s) => s.quick.hotkey);
  return useHotkeyRecorderCore({
    current,
    save: settingsApi.updateRegionHotkey,
    onSaved: setRegionHotkey,
    defaultValue: defaultRegionHotkey(IS_MAC),
    others: [
      { labelKey: OS_HOTKEY_LABEL_KEYS.ask, combo: ask },
      { labelKey: OS_HOTKEY_LABEL_KEYS.quickExport, combo: quickExport },
    ],
  });
}
