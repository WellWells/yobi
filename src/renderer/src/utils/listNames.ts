const HALF_WIDTH = /[!-\u024F]/;
const HAN = /\p{Script=Han}/u;

function meets(before: string, after: string): boolean {
  return (HAN.test(before) && HALF_WIDTH.test(after)) || (HALF_WIDTH.test(before) && HAN.test(after));
}

export function listNames(names: readonly string[], locale: string): string {
  try {
    return new Intl.ListFormat(locale, { type: 'conjunction' }).formatToParts(names).reduce((text, part) => {
      const joint = text !== '' && meets(text.at(-1) ?? '', part.value.charAt(0)) ? ' ' : '';
      return `${text}${joint}${part.value}`;
    }, '');
  } catch {
    return names.join(', ');
  }
}
