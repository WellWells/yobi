import { PROVIDER_URLS, providerFromUrl } from '../../shared/types';
import type { Provider } from '../../shared/types';
import { isSamePage, TEMPORARY_CHAT_QUERY } from './pageReuse';

export function supportsTemporaryChat(provider: Provider): boolean {
  return provider !== 'perplexity';
}

export function temporaryChatUrl(url: string): string {
  const provider = providerFromUrl(url);
  const query = TEMPORARY_CHAT_QUERY[provider];
  if (!query || !isSamePage(url, PROVIDER_URLS[provider])) return url;
  const parsed = new URL(url);
  parsed.searchParams.set(query.name, query.value);
  return parsed.href;
}
