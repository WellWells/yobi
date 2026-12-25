export interface MailAddress {
  name?: string;
  address: string;
}

const LOCAL_CHAR = String.raw`[^\s"(),:;<>@[\]\\\p{C}，；、。：＜＞（）「」]`;
const LOCAL = String.raw`(?:${LOCAL_CHAR}+|"(?:[^"\\\p{C}]|\\[^\p{C}])+")`;
const DOMAIN = String.raw`[\p{L}\p{N}\p{M}_-]+(?:\.[\p{L}\p{N}\p{M}_-]+)+`;
const ADDRESS = new RegExp(`^${LOCAL}@${DOMAIN}$`, 'u');

export function isMailAddress(text: string): boolean {
  return ADDRESS.test(text);
}

const SPACELESS = String.raw`[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Bopomofo}\p{scx=Hangul}]`;
const SIGN = String.raw`[^\p{L}\p{N}._%+-]`;
const RUN_BEFORE = new RegExp(`(@?)(${LOCAL_CHAR}*)$`, 'u');
const STARTS_HERE = new RegExp(String.raw`(?:^|${SPACELESS}|(?![\x00-\x7F])[\p{P}\p{S}])${SIGN}*$`, 'u');
const AFTER_ANOTHER = new RegExp(`^${DOMAIN}${SIGN}+$`, 'u');
const GOES_ON = new RegExp(String.raw`^(?:[_-]|\.[\p{L}\p{N}]|(?!${SPACELESS})[\p{L}\p{N}])`, 'u');
const LOOK_BACK = 320;

export function namesAddress(words: string, address: string): boolean {
  const text = words.toLowerCase();
  const wanted = address.toLowerCase();
  for (let at = text.indexOf(wanted); at >= 0; at = text.indexOf(wanted, at + 1)) {
    const [, joined, run] = RUN_BEFORE.exec(text.slice(Math.max(0, at - LOOK_BACK), at))!;
    const starts = STARTS_HERE.test(run) || (joined !== '' && AFTER_ANOTHER.test(run));
    const end = at + wanted.length;
    if (starts && !GOES_ON.test(text.slice(end, end + 4))) return true;
  }
  return false;
}

function cut(text: string, separates: RegExp): string[] {
  const pieces: string[] = [];
  let piece = '';
  let quoted = false;
  let angled = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted && ch === '\\') {
      piece += ch + (text[++i] ?? '');
      continue;
    }
    if (ch === '"' && !angled) quoted = !quoted;
    else if (!quoted && ch === '<') angled = true;
    else if (!quoted && ch === '>') angled = false;
    if (!quoted && !angled && separates.test(ch)) {
      pieces.push(piece);
      piece = '';
    } else piece += ch;
  }
  return [...pieces, piece].map((one) => one.trim()).filter(Boolean);
}

function readName(text: string, address: string): string | null {
  const bare = text.replace(/"(?:[^"\\]|\\.)*"/gs, ' ');
  const name = text
    .replace(/"((?:[^"\\]|\\.)*)"/gs, (_all, inner: string) => inner.replace(/\\(.)/gs, '$1'))
    .trim().replace(/^'(.*)'$/s, '$1').trim();
  if (name.toLowerCase() === address.toLowerCase()) return '';
  return /["<>@]/.test(bare) ? null : name;
}

function parseOne(text: string): MailAddress | null {
  if (isMailAddress(text)) return { address: text };
  const angled = /^(.*)<([^<>]*)>$/s.exec(text);
  if (!angled) return null;
  const address = angled[2].trim();
  if (!isMailAddress(address)) return null;
  const name = readName(angled[1], address);
  if (name === null) return null;
  return name ? { name, address } : { address };
}

function parseRun(text: string): MailAddress[] | null {
  for (const separator of [/[，；、]/, /\s/]) {
    const pieces = cut(text, separator);
    if (pieces.length < 2) continue;
    const found = pieces.map(parseOne);
    if (found.every((one) => one !== null)) return found;
  }
  return null;
}

export function parseAddressList(text: string): { addresses: MailAddress[]; bad: string[] } {
  const addresses: MailAddress[] = [];
  const bad: string[] = [];
  for (const piece of cut(text, /[,;\r\n]/)) {
    const one = parseOne(piece);
    const found = one ? [one] : parseRun(piece);
    if (found) addresses.push(...found);
    else bad.push(piece);
  }
  return { addresses, bad };
}

export function quoteName(name: string): string {
  const flat = name.replace(/[\s\p{Cc}]+/gu, ' ').trim();
  return /[()<>[\]:;@\\,"]/.test(flat) ? `"${flat.replace(/["\\]/g, '\\$&')}"` : flat;
}

export function formatAddress(one: MailAddress): string {
  const name = quoteName(one.name ?? '');
  return name && name !== one.address && name !== `"${one.address}"` ? `${name} <${one.address}>` : one.address;
}
