import { byokGroupIdFromUrl, byokIdFromUrl, PROVIDER_URLS, PROVIDERS } from './types';

const TEXT = 'q';
const TEMPORARY = 'temporary-chat';
const MODEL = 'model';

export const ADDRESS_TEXT_MAX = 5_000;
export const ADDRESS_BYTES_MAX = 64 * 1_024;

export interface AddressArgs {
  text: string;
  temporary: boolean;
  model: string;
}

export function readAddress(search: string): AddressArgs {
  const args = new URLSearchParams(search);
  return {
    text: (args.get(TEXT) ?? '').trim(),
    temporary: args.get(TEMPORARY) === 'true',
    model: (args.get(MODEL) ?? '').trim().toLowerCase(),
  };
}

export function writeAddress(search: string, { text, temporary, model }: AddressArgs): string {
  const args = new URLSearchParams(search);
  for (const name of [TEXT, TEMPORARY, MODEL]) args.delete(name);
  if (text) args.set(TEXT, text);
  if (temporary) args.set(TEMPORARY, 'true');
  if (model) args.set(MODEL, model);
  const written = args.toString();
  return written ? `?${written}` : '';
}

export function carriedSearch(search: string): string {
  return writeAddress('', readAddress(search));
}

export function modelArg(url: string): string {
  const provider = PROVIDERS.find((name) => PROVIDER_URLS[name] === url);
  return provider ?? (byokIdFromUrl(url) ?? byokGroupIdFromUrl(url) ?? '').toLowerCase();
}
