interface SecretPattern {
  re: RegExp;
  label: string;
}

const STRUCTURED: SecretPattern[] = [
  { re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, label: 'PRIVATE KEY' },
  { re: /"private_key"\s*:\s*"(?:[^"\\]|\\.)*"/g, label: 'PRIVATE KEY' },
  { re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, label: 'AWS KEY' },
  { re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b/g, label: 'TOKEN' },
  { re: /\bgithub_pat_[A-Za-z0-9_]{22,}\b/g, label: 'TOKEN' },
  { re: /\bAIza[0-9A-Za-z_-]{35}\b/g, label: 'TOKEN' },
  { re: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g, label: 'TOKEN' },
  { re: /\bsk-[A-Za-z0-9_-]{20,}\b/g, label: 'TOKEN' },
  { re: /\bxapp-\d-[0-9A-Za-z-]{10,}\b/g, label: 'TOKEN' },
  { re: /(?<!\d)\d{8,10}:AA[\w-]{33}(?![\w-])/g, label: 'TOKEN' },
  { re: /\b(?:gsk_|xai-|pplx-)[A-Za-z0-9]{20,}\b/g, label: 'TOKEN' },
  { re: /\byobi_[A-Za-z0-9_-]{43}(?![\w-])/g, label: 'TOKEN' },
  { re: /\b(?:ntn|secret)_[A-Za-z0-9]{40,}\b/g, label: 'TOKEN' },
  { re: /\bglpat-[A-Za-z0-9_-]{20,}\b/g, label: 'TOKEN' },
  { re: /\bdop_v1_[a-f0-9]{64}\b/g, label: 'TOKEN' },
  { re: /\bey[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, label: 'JWT' },
];

const CREDENTIAL_WORD = '(?:access[_-]?token|refresh[_-]?token|id[_-]?token|client[_-]?secret|'
  + 'api[_-]?key|apikey|auth[_-]?token|session[_-]?token|secret[_-]?key|private[_-]?key|'
  + 'password|passwd|passphrase|credential|authorization|bearer|token|secret)';

const KEY_SHAPE: SecretPattern[] = [
  {
    re: new RegExp(`("?\\b${CREDENTIAL_WORD}"?\\s*[:=]\\s*")([^"\\n]{6,})(")`, 'gi'),
    label: 'SECRET',
  },
  {
    re: new RegExp(`^(\\s*(?:export\\s+)?[A-Za-z0-9_.-]*${CREDENTIAL_WORD}[A-Za-z0-9_.-]*\\s*=\\s*)(\\S{6,})$`, 'gim'),
    label: 'SECRET',
  },
  { re: /\b(Authorization\s*:\s*(?:Bearer|Basic|Token|Bot)\s+)(\S{6,})/gi, label: 'SECRET' },
  { re: /(\s--?(?:password|token|api[-_]?key|secret)[= ])(\S{6,})/gi, label: 'SECRET' },
  {
    re: new RegExp(`([?&]${CREDENTIAL_WORD}=)([^&\\s"']{6,})`, 'gi'),
    label: 'SECRET',
  },
];

function redactStructured(text: string): string {
  let out = text;
  for (const { re, label } of STRUCTURED) out = out.replace(re, `[REDACTED ${label}]`);
  return out;
}

function redactKeyShapes(text: string): string {
  let out = text;
  for (const { re, label } of KEY_SHAPE) {
    out = out.replace(re, (_match, lead: string, _value: string, tail: unknown) =>
      `${lead}[REDACTED ${label}]${typeof tail === 'string' ? tail : ''}`);
  }
  return out;
}

function entropyPerChar(s: string): number {
  const freq = new Map<string, number>();
  for (const ch of s) freq.set(ch, (freq.get(ch) ?? 0) + 1);
  let bits = 0;
  for (const count of freq.values()) {
    const p = count / s.length;
    bits -= p * Math.log2(p);
  }
  return bits;
}

const BASE64ISH = /[A-Za-z0-9+/=_-]{40,}/g;
const COMPOSITE = /[A-Za-z0-9+=_.:-]{40,}/g;
const ENTROPY_THRESHOLD = 3.5;

const URL_RUN = /\bhttps?:\/\/[^\s"'<>)\]]+/gi;

function redactHighEntropy(text: string): string {
  const redact = (match: string): string =>
    (entropyPerChar(match) >= ENTROPY_THRESHOLD ? '[REDACTED SECRET]' : match);

  const urls: string[] = [];
  const parked = text.replace(URL_RUN, (url) => {
    urls.push(url);
    return `\u0000URL${urls.length - 1}\u0000`;
  });
  const scanned = parked.replace(BASE64ISH, redact).replace(COMPOSITE, redact);
  return scanned.replace(/\u0000URL(\d+)\u0000/g, (_m, i: string) => urls[Number(i)] ?? '');
}

export function maskSecrets(text: string, localSource: boolean): string {
  if (!text) return text;
  const named = redactKeyShapes(redactStructured(text));
  return localSource ? redactHighEntropy(named) : named;
}
