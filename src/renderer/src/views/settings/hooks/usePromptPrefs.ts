import { useCallback, useEffect, useRef, useState } from 'react';
import { settingsApi } from '../../../api/electronApi';
import { useI18nStore } from '../../../store/i18nStore';
import { useAppStore } from '../../../store/appStore';
import type { PromptPreferences } from '../../../../../shared/types';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import { withLanguagePlaceholder } from '../../../../../shared/promptLanguage';
import { DEFAULT_STORY_STYLE, normalizeStoryStyle } from '../../../../../shared/storyPrompts';
import type { StoryStyle } from '../../../../../shared/storyPrompts';
import { useAnswerPrefs } from './useAnswerPrefs';

export function buildCombinedPrompt(
  prefs: PromptPreferences,
  t: (key: string) => string,
): string {
  const parts: string[] = [];
  if ((prefs.nickname ?? '').trim()) {
    parts.push(fillTemplate(t('settings.prompt.built.nickname'), { name: prefs.nickname!.trim() }));
  }
  if (prefs.tone !== 'default') {
    parts.push(t(`settings.prompt.built.tone.${prefs.tone}`));
  }
  if (prefs.length !== 'auto') {
    parts.push(t(`settings.prompt.built.length.${prefs.length}`));
  }
  if (prefs.customInstructions.trim()) {
    parts.push(`${t('settings.prompt.built.extra')}${prefs.customInstructions.trim()}`);
  }
  return parts.filter(Boolean).join('\n');
}

export function buildPromptPreview(
  prefs: PromptPreferences,
  syncLanguage: boolean,
  languageName: string,
  t: (key: string) => string,
): string {
  const languageLine = syncLanguage
    ? fillTemplate(t('settings.prompt.preview.language'), { language: languageName })
    : '';
  return [buildCombinedPrompt(prefs, t), languageLine].filter(Boolean).join('\n');
}

export function youtubePromptToStore(text: string, builtIn: string): string {
  const trimmed = text.trim();
  return !trimmed || withLanguagePlaceholder(trimmed) === withLanguagePlaceholder(builtIn.trim()) ? '' : text;
}

export function usePromptPrefs() {
  const t = useI18nStore((s) => s.t);
  const answers = useAnswerPrefs();
  const { adoptPromptPrefs, setSyncSystemLanguageToModel } = answers;
  const [youtubePrompt, setYoutubePrompt] = useState('');
  const [youtubeSaveFailed, setYoutubeSaveFailed] = useState(false);
  const youtubeSaveRevision = useRef(0);
  const youtubePending = useRef(Promise.resolve(true));
  const [youtubeDraft, setYoutubeDraft] = useState<string | null>(null);
  const [storyStyle, setStoryStyle] = useState<StoryStyle>(DEFAULT_STORY_STYLE);
  const youtubeDefault = t('youtube.prompt.default');
  const youtubePromptText = youtubeDraft ?? (youtubePrompt || youtubeDefault);
  const youtubeCustomized = youtubePromptToStore(youtubePromptText, youtubeDefault) !== '';

  useEffect(() => {
    void settingsApi.getYoutubePrompt().then((value) => {
      if (youtubeSaveRevision.current === 0) setYoutubePrompt(value);
    });
    void settingsApi.getStoryStyle().then(setStoryStyle);
  }, []);

  const handleStoryStyleChange = useCallback((style: string) => {
    const next = normalizeStoryStyle(style);
    setStoryStyle(next);
    void settingsApi.updateStoryStyle(next).then(setStoryStyle);
  }, []);

  const commitYoutubePrompt = useCallback((text: string): Promise<boolean> => {
    const stored = youtubePromptToStore(text, youtubeDefault);
    const submittedDraft = youtubeDraft;
    const version = ++youtubeSaveRevision.current;
    setYoutubeSaveFailed(false);
    youtubePending.current = youtubePending.current.then(async () => {
      try {
        const saved = await settingsApi.updateYoutubePrompt(stored);
        if (!saved) {
          if (version === youtubeSaveRevision.current) setYoutubeSaveFailed(true);
          return false;
        }
        if (version === youtubeSaveRevision.current) {
          setYoutubePrompt(stored);
          setYoutubeDraft((draft) => draft === submittedDraft ? null : draft);
        }
        return true;
      } catch {
        if (version === youtubeSaveRevision.current) setYoutubeSaveFailed(true);
        return false;
      }
    });
    return youtubePending.current;
  }, [youtubeDefault, youtubeDraft]);

  const applyPromptReset = useCallback((prefs: PromptPreferences, syncLang: boolean, ytPrompt: string, story: StoryStyle) => {
    youtubeSaveRevision.current++;
    setStoryStyle(normalizeStoryStyle(story));
    setYoutubeSaveFailed(false);
    adoptPromptPrefs(prefs);
    setSyncSystemLanguageToModel(syncLang);
    setYoutubePrompt(ytPrompt);
    setYoutubeDraft(null);
    useAppStore.getState().setUserNickname(prefs.nickname ?? '');
  }, []);

  return {
    ...answers,
    youtubePromptText,
    youtubeSaveFailed,
    youtubeCustomized,
    setYoutubeDraft,
    commitYoutubePrompt,
    storyStyle,
    handleStoryStyleChange,
    applyPromptReset,
  };
}
