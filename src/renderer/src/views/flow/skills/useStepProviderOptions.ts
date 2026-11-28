import { PROVIDER_DROPDOWN_MAX_HEIGHT, providerSectionsToSelectData, type ProviderSelectGroup, type ProviderSelectOption } from '../../../config/models';
import { useProviderModels } from '../../../hooks/useProviderModels';
import { useAppStore } from '../../../store/appStore';
import { llmProviderLabel } from '../flowCapabilities';
import { useNamedModels } from '../useNamedModels';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import { isByokTargetUrl } from '../../../../../shared/types';

export interface StepProviderOptions {
  options: (ProviderSelectGroup | ProviderSelectOption)[];
  /** A BYOK key the step names that Settings no longer has. */
  missingKey: boolean;
  /** The line under an empty field: which model "the current model" is right now. */
  currentHint: string;
  maxDropdownHeight: number;
}

/**
 * The model picker of a step that asks a model (`llm`, the rss step's skip rules): "the current
 * model" first, then every model, and a model the step names that is gone shown by name. A deleted
 * BYOK key stays in the list so the field is never blank over a step that still asks for it.
 */
export function useStepProviderOptions(provider: string, t: (key: string) => string): StepProviderOptions {
  const { sections, hiddenSuffix } = useProviderModels(provider);
  const namedModels = useNamedModels();
  const chatModelUrl = useAppStore((s) => s.aiUrl);
  const pickerModels = sections.flatMap((section) => section.models);
  const missing = provider !== '' && !pickerModels.some((model) => model.url === provider);
  const options = [
    { value: '', label: t('flow.skill.llm.providerCurrent') },
    ...providerSectionsToSelectData(sections, hiddenSuffix),
    ...(missing ? [{
      value: provider,
      label: isByokTargetUrl(provider) ? t('flow.skill.llm.providerMissing') : (llmProviderLabel(provider, namedModels) || provider),
    }] : []),
  ];
  const chatModel = pickerModels.find((model) => model.url === chatModelUrl)?.label
    ?? llmProviderLabel(chatModelUrl, namedModels);
  return {
    options,
    missingKey: missing && isByokTargetUrl(provider),
    currentHint: chatModel
      ? fillTemplate(t('flow.skill.llm.providerCurrent.hint'), { model: chatModel })
      : t('flow.skill.llm.providerCurrent.hintUnnamed'),
    maxDropdownHeight: PROVIDER_DROPDOWN_MAX_HEIGHT,
  };
}
