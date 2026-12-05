import { maskTranslation, unmaskTranslation } from '../../../shared/translateMask';

type Converter = (text: string) => string;

let loading: Promise<Converter> | null = null;

export function loadOpencc(): Promise<Converter> {
  loading ??= import('./openccBundle')
    .then((bundle) => bundle.convertCnToTaiwan)
    .catch((err: unknown) => {
      loading = null;
      throw err;
    });
  return loading;
}

export async function convertToTraditional(text: string): Promise<string> {
  const convert = await loadOpencc();
  const masked = maskTranslation(text);
  const result = unmaskTranslation(convert(masked.text), masked);
  return result.ok ? result.text : text;
}
