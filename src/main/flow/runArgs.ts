interface ArgToken {
  text: string;
  quoted: boolean;
}

export interface RunArgument {
  value: string;
  filled: boolean;
}

function splitArgs(input: string): ArgToken[] {
  const out: ArgToken[] = [];
  let token = '';
  let started = false;
  let quoted = false;
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      if (started) out.push({ text: token, quoted });
      token = '';
      started = false;
      quoted = false;
      i++;
      continue;
    }
    const reference = ch === '{' ? /^\{\{[^}]+\}\}/.exec(input.slice(i)) : null;
    if (reference) {
      token += reference[0];
      started = true;
      i += reference[0].length;
      continue;
    }
    const apostrophe = ch === "'" && started && /[\p{L}\p{N}]/u.test(input[i - 1]);
    started = true;
    const opensQuote = ch === '"' || (ch === "'" && !apostrophe);
    const close = opensQuote ? input.indexOf(ch, i + 1) : -1;
    if (close === -1) {
      token += ch;
      i++;
      continue;
    }
    token += input.slice(i + 1, close);
    quoted = true;
    i = close + 1;
  }
  if (started) out.push({ text: token, quoted });
  return out;
}

export function parseArgs(input: string): string[] {
  return splitArgs(input).map((token) => token.text);
}

export function resolveRunArgs(template: string, fill: (text: string) => string): RunArgument[] {
  return splitArgs(template).flatMap(({ text, quoted }) => {
    const value = fill(text);
    if (!value && text && !quoted) return [];
    return [{ value, filled: value !== text }];
  });
}

export const RUN_ARGV_KEY = '__argv';

export function runArgumentsOf(config: Record<string, string>): RunArgument[] {
  const resolved = config[RUN_ARGV_KEY];
  if (resolved === undefined) return parseArgs(config.args ?? '').map((value) => ({ value, filled: false }));
  return JSON.parse(resolved) as RunArgument[];
}
