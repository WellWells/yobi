import React from 'react';
import { perplexityModelApi } from '../../api/electronApi';
import { useAppStore } from '../../store/appStore';
import { selectedPerplexityModel } from '../../../../shared/perplexityModels';
import type { PerplexityModelChoice, PerplexityModelState } from '../../../../shared/perplexityModels';
import { ProviderModelSubmenu, SubmenuSummaryText } from './ProviderModelSubmenu';
import type { ProviderSubmenuRowProps } from './ProviderModelSubmenu';

export function choosePerplexityModel(patch: Partial<PerplexityModelChoice>): void {
  const { perplexityModels, setPerplexityModels } = useAppStore.getState();
  if (perplexityModels) setPerplexityModels({ ...perplexityModels, choice: { ...perplexityModels.choice, ...patch } });
  void perplexityModelApi.set(patch).then(setPerplexityModels);
}

export const PerplexityModelSummary: React.FC<{ state: PerplexityModelState }> = ({ state }) => (
  <SubmenuSummaryText text={selectedPerplexityModel(state)?.label ?? null} />
);

interface PerplexityModelSubmenuProps extends ProviderSubmenuRowProps {
  state: PerplexityModelState;
}

export const PerplexityModelSubmenu: React.FC<PerplexityModelSubmenuProps> = ({ state, ...row }) => {
  if (!state.catalog) return null;
  return (
    <ProviderModelSubmenu
      {...row}
      entries={state.catalog.models}
      selectedModelId={state.choice.modelId}
      summary={<PerplexityModelSummary state={state} />}
      onPickModel={(modelId) => choosePerplexityModel({ modelId })}
    />
  );
};
