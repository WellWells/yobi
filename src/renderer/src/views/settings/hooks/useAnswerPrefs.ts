import { useCallback, useEffect, useRef, useState } from 'react';
import { settingsApi } from '../../../api/electronApi';
import { useAppStore } from '../../../store/appStore';
import type { PromptLength, PromptPreferences, PromptTone } from '../../../../../shared/types';

const DEFAULT_PREFS: PromptPreferences = {
  tone: 'default',
  length: 'auto',
  customInstructions: '',
};

export function useAnswerPrefs() {
  const [promptPrefs, setPromptPrefs] = useState<PromptPreferences>(DEFAULT_PREFS);
  const [syncSystemLanguageToModel, setSyncSystemLanguageToModel] = useState(false);

  const saved = useRef<PromptPreferences>(DEFAULT_PREFS);
  const adoptPromptPrefs = useCallback((prefs: PromptPreferences) => {
    saved.current = prefs;
    setPromptPrefs(prefs);
  }, []);
  const readAnswerPrefs = useCallback(() => {
    void settingsApi.getPromptPreferences().then(adoptPromptPrefs);
    void settingsApi.getSyncSystemLanguageToModel().then(setSyncSystemLanguageToModel);
  }, [adoptPromptPrefs]);
  useEffect(readAnswerPrefs, [readAnswerPrefs]);

  const savePromptPrefs = useCallback(async (prefs: PromptPreferences) => {
    useAppStore.getState().setUserNickname(prefs.nickname ?? '');
    const keys = (Object.keys(prefs) as (keyof PromptPreferences)[]).filter((key) => prefs[key] !== saved.current[key]);
    if (keys.length === 0) return;
    const changed: Partial<PromptPreferences> = Object.fromEntries(keys.map((key) => [key, prefs[key]]));
    const before = saved.current;
    saved.current = { ...before, ...changed };
    const notSaved = (): void => {
      const back = keys.filter((key) => saved.current[key] === changed[key]).map((key) => [key, before[key]]);
      saved.current = { ...saved.current, ...Object.fromEntries(back) };
    };
    try {
      if (!await settingsApi.updatePromptPreferences(changed)) notSaved();
    } catch (err) {
      notSaved();
      throw err;
    }
  }, []);

  const prefsRef = useRef(promptPrefs);
  useEffect(() => { prefsRef.current = promptPrefs; }, [promptPrefs]);

  const commitCustomInstructions = useCallback(async (text: string, base: string): Promise<boolean | 'changed'> => {
    const current = prefsRef.current;
    if (current.customInstructions !== base) return 'changed';
    try {
      if (!await settingsApi.updatePromptPreferences({ customInstructions: text })) return false;
    } catch {
      return false;
    }
    saved.current = { ...saved.current, customInstructions: text };
    const next = { ...prefsRef.current, customInstructions: text };
    prefsRef.current = next;
    setPromptPrefs(next);
    return true;
  }, []);

  const handleToggleSyncSystemLanguageToModel = useCallback(async () => {
    const next = !syncSystemLanguageToModel;
    await settingsApi.updateSyncSystemLanguageToModel(next);
    setSyncSystemLanguageToModel(next);
  }, [syncSystemLanguageToModel]);

  const handleToneChange = useCallback((tone: string) => {
    const next = { ...promptPrefs, tone: tone as PromptTone };
    setPromptPrefs(next);
    void savePromptPrefs(next);
  }, [promptPrefs, savePromptPrefs]);

  const handleLengthChange = useCallback((length: string) => {
    const next = { ...promptPrefs, length: length as PromptLength };
    setPromptPrefs(next);
    void savePromptPrefs(next);
  }, [promptPrefs, savePromptPrefs]);

  return {
    promptPrefs,
    setPromptPrefs,
    adoptPromptPrefs,
    readAnswerPrefs,
    syncSystemLanguageToModel,
    setSyncSystemLanguageToModel,
    savePromptPrefs,
    commitCustomInstructions,
    handleToggleSyncSystemLanguageToModel,
    handleToneChange,
    handleLengthChange,
  };
}
