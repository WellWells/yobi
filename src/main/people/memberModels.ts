import { PROVIDERS, PROVIDER_URLS, buildByokGroupUrl, buildByokUrl, isModelUrlHidden } from '../../shared/types';
import type { MemberModel } from '../../shared/people';
import { config, getHiddenSources } from '../config';
import { getProviderLabel } from '../providers';

export function offeredModels(): MemberModel[] {
  const hidden = getHiddenSources();
  const types = new Map(config.byokInstances.map(({ id, providerType }) => [buildByokUrl(id), providerType]));
  return [
    ...types.keys(),
    ...config.byokGroups.filter(({ memberIds }) => memberIds.length > 0).map(({ id }) => buildByokGroupUrl(id)),
    ...PROVIDERS.map((provider) => PROVIDER_URLS[provider]),
  ].filter((url) => !isModelUrlHidden(url, hidden)).map((url) => {
    const type = types.get(url);
    return { url, label: getProviderLabel(url), ...(type ? { type } : {}) };
  });
}
