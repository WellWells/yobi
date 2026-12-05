import type { SettingsSnapshot } from '../../../shared/types';
import { useAppStore } from '../store/appStore';
import { useShortcutStore } from '../store/shortcutStore';
import { useExportSettingsStore } from '../store/exportSettingsStore';

export async function applyShortcutSnapshot(snapshot: Pick<SettingsSnapshot, 'hotkey' | 'regionHotkey' | 'shortcuts'>): Promise<void> {
  useAppStore.getState().setHotkey(snapshot.hotkey);
  useAppStore.getState().setRegionHotkey(snapshot.regionHotkey);
  useShortcutStore.getState().setOverrides(snapshot.shortcuts ?? {});
  await useExportSettingsStore.getState().reload();
}
