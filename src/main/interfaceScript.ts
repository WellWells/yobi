import { responseLanguage } from '../shared/promptLanguage';

export function nameLanguageRule(locale: string, what: string): string {
  return `- Write it in ${responseLanguage(locale)}, whatever language the ${what} is in. Keep proper names (people, products, places) as written.`;
}

type Convert = (text: string) => string;

let toTraditional: Promise<Convert> | null = null;
let toSimplified: Promise<Convert> | null = null;

function traditional(): Promise<Convert> {
  toTraditional ??= import('opencc-js/cn2t').then(({ default: OpenCC }) => OpenCC.Converter({ from: 'cn', to: 'tw' }));
  return toTraditional;
}

function simplified(): Promise<Convert> {
  toSimplified ??= import('opencc-js/t2cn').then(({ default: OpenCC }) => OpenCC.Converter({ from: 'tw', to: 'cn' }));
  return toSimplified;
}

const HAN = /\p{Script=Han}/u;

export async function inInterfaceScript(text: string, locale: string): Promise<string> {
  if (!HAN.test(text)) return text;
  if (locale === 'zh-TW') return (await traditional())(text);
  if (locale === 'zh-CN') return (await simplified())(text);
  return text;
}
