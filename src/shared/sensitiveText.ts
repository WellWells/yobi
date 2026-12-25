import { maskSecrets } from './secretMask';

export type SensitiveKind = 'secret' | 'idNumber' | 'card';

const ALONE_BEFORE = '(?<![\\p{L}\\p{N}_@-])';
const ALONE_AFTER = '(?![\\p{L}\\p{N}_@-])';

const ID_NUMBER = new RegExp(`${ALONE_BEFORE}[A-Za-z][1289]\\d{8}${ALONE_AFTER}`, 'gu');
const ID_LETTER = 'ABCDEFGHJKLMNPQRSTUVXYWZIO';

const DIGIT_RUN = new RegExp(`${ALONE_BEFORE}\\d+(?:[ -]\\d+)*${ALONE_AFTER}`, 'gu');
const CARD_PREFIX = /^(?:4|5[1-5]|2[2-7]|3[47]|35|62|6011|65)/;

function validIdNumber(id: string): boolean {
  const code = ID_LETTER.indexOf(id[0].toUpperCase()) + 10;
  const digits = [Math.floor(code / 10), code % 10, ...id.slice(1).split('').map(Number)];
  const weights = [1, 9, 8, 7, 6, 5, 4, 3, 2, 1, 1];
  return digits.reduce((sum, digit, index) => sum + digit * weights[index], 0) % 10 === 0;
}

function passesLuhn(digits: string): boolean {
  let sum = 0;
  for (let index = 0; index < digits.length; index += 1) {
    let digit = Number(digits[digits.length - 1 - index]);
    if (index % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

function isCardNumber(digits: string): boolean {
  return digits.length >= 13 && digits.length <= 19 && CARD_PREFIX.test(digits) && passesLuhn(digits);
}

function hasCardNumber(text: string): boolean {
  for (const [run] of text.matchAll(DIGIT_RUN)) {
    let digits = '';
    for (const group of run.split(/[ -]/)) {
      if (digits.length + group.length > 19) break;
      digits += group;
      if (isCardNumber(digits)) return true;
    }
  }
  return false;
}

const PLAIN_CREDENTIAL = /\b(?:password|passwd|passphrase|pwd|pin|api[_-]?key|token|secret)\s*[:=]\s*[^\s"']{4,}/i;

export function sensitiveKinds(raw: string): SensitiveKind[] {
  if (!raw) return [];
  const text = raw.normalize('NFKC');
  return [
    ...(maskSecrets(text, false) !== text || PLAIN_CREDENTIAL.test(text) ? ['secret' as const] : []),
    ...([...text.matchAll(ID_NUMBER)].some(([id]) => validIdNumber(id)) ? ['idNumber' as const] : []),
    ...(hasCardNumber(text) ? ['card' as const] : []),
  ];
}
