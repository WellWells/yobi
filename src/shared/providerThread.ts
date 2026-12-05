import { PROVIDER_URLS, PROVIDERS, type Provider } from './types';

const LEGACY_THREAD_HOSTS: Partial<Record<Provider, readonly string[]>> = {
  chatgpt: ['chat.openai.com'],
};

function threadHosts(provider: Provider): readonly string[] {
  const host = new URL(PROVIDER_URLS[provider]).hostname.toLowerCase().replace(/^www\./, '');
  return [host, ...(LEGACY_THREAD_HOSTS[provider] ?? [])];
}

export function providerOfThreadUrl(url: string): Provider | null {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  const host = parsed.hostname.toLowerCase();
  return PROVIDERS.find((provider) =>
    threadHosts(provider).some((known) => host === known || host.endsWith(`.${known}`))) ?? null;
}
