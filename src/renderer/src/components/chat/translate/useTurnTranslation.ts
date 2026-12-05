import { MICROSOFT_TRANSLATOR } from '../../../../../shared/lyricsTranslation';
import { useI18nStore } from '../../../store/i18nStore';
import { useMemo } from 'react';
import type { TurnMeta, TurnTranslation } from '../../../../../shared/conversationDoc';
import { fnv1a } from '../../../../../shared/fnv1a';
import { readTurnTranslation } from '../../../../../shared/translate';
import { findModelOption } from '../../../config/models';
import { useProviderModels } from '../../../hooks/useProviderModels';
import { NEW_CONVERSATION_KEY } from '../../../store/appStore';
import {
  translateBusy, turnKey, useTranslateStore, type TurnTranslateJob,
} from '../../../store/translateStore';

export interface TurnTranslationState {
  key: string;
  translation: TurnTranslation | null;
  outdated: boolean;
  job: TurnTranslateJob | undefined;
  busy: boolean;
}

export function useTurnTranslation(path: string, turnIndex: number, meta: TurnMeta, response: string): TurnTranslationState {
  const key = turnKey(path, turnIndex);
  const temp = !path || path === NEW_CONVERSATION_KEY;
  const job = useTranslateStore((s) => s.jobs[key]);
  const remembered = useTranslateStore((s) => (temp ? s.memory[key] : undefined));
  const hash = useMemo(() => fnv1a(response.trim()), [response]);
  const stored = temp ? remembered ?? null : readTurnTranslation(meta);
  const outdated = stored !== null && stored.h !== hash;
  const translation = (temp && outdated) || (outdated && replacedBy(stored, response)) ? null : stored;
  return { key, translation, outdated: translation !== null && outdated, job, busy: translateBusy(job) };
}

export function replacedBy(translation: TurnTranslation | null, response: string): boolean {
  return translation !== null && translation.text.trim() === response.trim();
}

export function useProviderLabel(): (url: string) => string {
  const { extraModels } = useProviderModels('');
  const t = useI18nStore((s) => s.t);
  return useMemo(() => (url: string) => url === MICROSOFT_TRANSLATOR ? t('lyrics.translator') : findModelOption(url, extraModels).label, [extraModels, t]);
}
