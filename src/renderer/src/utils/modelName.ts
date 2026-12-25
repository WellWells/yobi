import { PROVIDERS, PROVIDER_LABELS, PROVIDER_URLS, isByokTargetUrl, pickerUrl } from '../../../shared/types';

export interface NamedModel {
  url: string;
  label: string;
}

export function llmProviderLabel(
  providerUrl: string | undefined,
  models: readonly NamedModel[] = [],
  byokFallback = '',
): string {
  const url = pickerUrl((providerUrl ?? '').trim());
  if (!url) return '';
  const provider = PROVIDERS.find((key) => PROVIDER_URLS[key] === url);
  if (provider) return PROVIDER_LABELS[provider];
  if (isByokTargetUrl(url)) return models.find((model) => model.url === url)?.label ?? byokFallback;
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}
