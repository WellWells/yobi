const TEX_COMMANDS = new Set([
  'backslash', 'bar', 'begin', 'beta', 'bf', 'big', 'bigcap', 'bigcup', 'bigg', 'bigl', 'bigoplus',
  'bigotimes', 'bigr', 'binom', 'bmod', 'boldsymbol', 'bot', 'bullet',
  'flat', 'forall', 'frac', 'frown',
  'nabla', 'ne', 'nearrow', 'neg', 'neq', 'newline', 'nexists', 'ngeq', 'nleq', 'nmid',
  'nolimits', 'not', 'notin', 'nparallel', 'nu', 'nwarrow',
  'rangle', 'rbrace', 'rceil', 'rfloor', 'rho', 'right', 'rightarrow', 'rightharpoonup',
  'rightleftharpoons', 'rvert',
  'tan', 'tanh', 'tau', 'tbinom', 'text', 'textbf', 'textit', 'textrm', 'textstyle', 'tfrac',
  'therefore', 'theta', 'tilde', 'times', 'to', 'top', 'triangle',
]);

const TEX_ONLY_IN_MATH = new Set(['n', 't']);

const WINDOWS_PATH_START = /^[A-Za-z]:\\(?!\\)/;

function letterRunAt(text: string, start: number): string {
  let end = start;
  while (end < text.length && /[A-Za-z]/.test(text[end])) end++;
  return text.slice(start, end);
}

export function escapeLiteralBackslashes(text: string): string {
  let out = '';
  let inString = false;
  let inMath = false;
  let windowsPath = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (!inString) {
      if (ch === '"') {
        inString = true;
        inMath = false;
        windowsPath = WINDOWS_PATH_START.test(text.slice(i + 1, i + 5));
      }
      out += ch;
      continue;
    }
    if (ch === '"') {
      inString = false;
      out += ch;
      continue;
    }
    if (windowsPath) {
      if (ch === '\\' && text[i + 1] !== '"') out += '\\\\';
      else if (ch === '\\') {
        out += '\\"';
        i++;
      } else out += ch;
      continue;
    }
    if (ch === '$') {
      const display = text[i + 1] === '$';
      if (inMath || !/\d/.test(text[i + (display ? 2 : 1)] ?? '')) inMath = !inMath;
      out += display ? '$$' : '$';
      if (display) i++;
      continue;
    }
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    const next = text[i + 1] ?? '';
    const bracket = next === '\\' ? (text[i + 2] ?? '') : next;
    if (bracket === '(' || bracket === '[') inMath = true;
    else if (bracket === ')' || bracket === ']') inMath = false;
    const word = /[bfnrt]/.test(next) ? letterRunAt(text, i + 1) : '';
    if (word && TEX_COMMANDS.has(word) && (inMath || !TEX_ONLY_IN_MATH.has(next))) {
      out += '\\\\';
      continue;
    }
    out += ch + next;
    i++;
  }
  return out;
}
