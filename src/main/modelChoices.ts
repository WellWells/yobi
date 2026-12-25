import { PROVIDERS, PROVIDER_LABELS, PROVIDER_URLS, buildByokGroupUrl, buildByokUrl, isModelUrlHidden, isModelUrlMissing } from '../shared/types';
import { config, getHiddenSources } from './config';

export interface ModelChoice {
  id: string;
  label: string;
  url: string;
}

function allModelChoices(): ModelChoice[] {
  return [
    ...PROVIDERS.map((provider) => ({ id: provider, label: PROVIDER_LABELS[provider], url: PROVIDER_URLS[provider] })),
    ...config.byokInstances.map((key) => ({ id: `byok:${key.id}`, label: key.name || key.model || key.id, url: buildByokUrl(key.id) })),
    ...config.byokGroups.map((group) => ({ id: `byokgroup:${group.id}`, label: group.name || group.id, url: buildByokGroupUrl(group.id) })),
  ];
}

export function modelChoices(): ModelChoice[] {
  const hidden = getHiddenSources();
  return allModelChoices().filter(({ url }) => !isModelUrlHidden(url, hidden) && !isModelUrlMissing(url, config));
}
