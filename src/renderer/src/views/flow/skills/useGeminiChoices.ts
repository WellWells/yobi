import { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { byokApi } from '../../../api/electronApi';
import { selectHiddenSources, useAppStore } from '../../../store/appStore';
import { geminiFallbackChoices, holdsGeminiKey } from './youtubeFallback';
import type { FallbackChoice } from './youtubeFallback';
import { isByokTargetUrl } from '../../../../../shared/types';
import type { ByokSettingsSnapshot } from '../../../../../shared/types';

export interface GeminiChoices {
  options: (FallbackChoice | { group: string; items: FallbackChoice[] })[];
  noKey: boolean;
  problem: 'removed' | 'noGemini' | null;
}

export function useGeminiChoices(selected: string, t: (key: string) => string): GeminiChoices {
  const hidden = useAppStore(useShallow(selectHiddenSources));
  const byokModels = useAppStore((s) => s.byokModels);
  const byokGroupModels = useAppStore((s) => s.byokGroupModels);
  const [snapshot, setSnapshot] = useState<ByokSettingsSnapshot | null>(null);

  useEffect(() => {
    let cancelled = false;
    void byokApi.getSettings().then((next) => { if (!cancelled) setSnapshot(next); });
    return () => { cancelled = true; };
  }, [byokModels, byokGroupModels]);

  if (!snapshot) return { options: [], noKey: false, problem: null };
  const { groups, keys } = geminiFallbackChoices(snapshot, hidden, selected);
  const shown = [...groups, ...keys];
  let problem: GeminiChoices['problem'] = null;
  if (isByokTargetUrl(selected)) {
    if (!shown.some(({ value }) => value === selected)) problem = 'removed';
    else if (!holdsGeminiKey(snapshot, selected)) problem = 'noGemini';
  }
  return {
    options: [
      ...(groups.length > 0 ? [{ group: t('settings.byok.group.title'), items: groups }] : []),
      ...(keys.length > 0 ? [{ group: t('settings.byok.title'), items: keys }] : []),
      ...(problem === 'removed' ? [{ value: selected, label: t('flow.skill.llm.providerMissing') }] : []),
    ],
    noKey: !shown.some(({ value }) => holdsGeminiKey(snapshot, value)),
    problem,
  };
}
