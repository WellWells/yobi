import type { FilledShellCommand } from './shellValues';
import { FlowUserError } from './userError';

type ValueOf = (name: string) => string;

const TOKEN = /\{\{([^}]+)\}\}/y;
const NUMBER = /^-?\d+(?:\.\d+)?$/;

function stickyMatch(pattern: RegExp, text: string, at: number): RegExpExecArray | null {
  pattern.lastIndex = at;
  return pattern.exec(text);
}

export function valueAsCommand(name: string): FlowUserError {
  return new FlowUserError('flow.error.shellValueAsCommand', { name }, `{{${name}}} stands where its value would decide what runs`);
}

class References {
  readonly env: Record<string, string> = {};
  private readonly names = new Map<string, string>();

  constructor(private readonly valueOf: ValueOf) {}

  value(name: string): string {
    return this.valueOf(name.trim()).replaceAll('\0', '');
  }

  fill(name: string, write: (variable: string) => string): string {
    const value = this.value(name);
    if (NUMBER.test(value)) return value;
    const key = name.trim();
    let variable = this.names.get(key);
    if (!variable) {
      variable = `YOBI_VALUE_${this.names.size + 1}`;
      this.names.set(key, variable);
      this.env[variable] = value;
    }
    return write(variable);
  }

  fillAll(text: string, write: (variable: string) => string, literal: (piece: string) => string = (piece) => piece): string {
    return text.split(/(\{\{[^}]+\}\})/).map((piece, index) => (
      index % 2 ? this.fill(piece.slice(2, -2), write) : literal(piece)
    )).join('');
  }
}

interface Frame {
  quote: '' | '"' | "'" | "$'";
  start: number;
  close?: ')' | ']';
  arithmetic?: boolean;
  depth: number;
}

function inArithmetic(frames: Frame[]): boolean {
  return frames.filter((frame) => frame.close).at(-1)?.arithmetic === true;
}

const ARITHMETIC = new RegExp([
  /\(\(|\$\[|(?:\[|\btest)\s[^]*-(?:eq|ne|[lg][te]|v)\s/,
  /\b(?:break|continue|declare|exit|export|float|integer|let|local|logout|print|printf|read|readonly|repeat|return|shift|typeset|unset)\s/,
  /\$\w+\[|\$\{(?:[!(]|[^}\n]*\[|[\w@*]+:(?![-=?+]))|\w\[[^\]\n]*\]\+?=/,
  /\b(?:COLUMNS|LINES|OPTIND|RANDOM|SECONDS)=/,
].map((pattern) => pattern.source).join('|'));

function runsInArithmetic(value: string): boolean {
  let depth = 0;
  let quote = '';
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (depth === 0) {
      if (ch === '[' && (i === 0 || /[\w\]]/.test(value[i - 1]))) depth = 1;
    } else if (ch === '`' || (ch === '$' && /[({[]/.test(value[i + 1] ?? ''))) {
      return true;
    } else if (quote) {
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'" || ch === '\\') {
      quote = ch === '\\' ? 'never' : ch;
    } else if (ch === '[') {
      depth++;
    } else if (ch === ']') {
      depth--;
    }
  }
  return false;
}

function oddBackticks(text: string): boolean {
  return (text.match(/(?<!\\)`/g) ?? []).length % 2 === 1;
}

function startsPosixCommand(before: string, backtick: boolean): boolean {
  const text = before.replace(/[ \t]+$/, '');
  if (text.endsWith('`') && !backtick && !oddBackticks(text)) return false;
  if (/(?:=\(|[<>]&|\$\{|\\[&|;({`])$/.test(text)) return false;
  return /(?:^|[&|;(\r\n`{]|[;\r\n)]\s*(?:do|then|else)|(?:^|[&|;(\r\n`{])\s*(?:if|elif|while|until|time))$/.test(text);
}

const COMMENT = /(?<![^\s;|&])#[^\n]*/y;

function refuseInHeredoc(before: string, name: string, value: string): void {
  const open = /\$\([^)]*$/.exec(before)?.[0] ?? (oddBackticks(before) ? before.slice(before.lastIndexOf('`')) : '');
  const arithmetic = /\$\(\((?:(?!\)\))[^])*$|\$\[[^\]]*$/.test(before);
  if (arithmetic ? !NUMBER.test(value.trim()) : open && startsPosixCommand(open, true)) throw valueAsCommand(name);
}

const HEREDOC = /<<(-?)[ \t]*(["']?)([A-Za-z_]\w*)\2/y;

const inBraces = (variable: string): string => `\${${variable}}`;

export function fillPosix(template: string, valueOf: ValueOf): FilledShellCommand {
  const refs = new References(valueOf);
  if (ARITHMETIC.test(template)) {
    for (const [, name] of template.matchAll(/\{\{([^}]+)\}\}/g)) {
      if (runsInArithmetic(refs.value(name))) throw valueAsCommand(name.trim());
    }
  }
  const frames: Frame[] = [{ quote: '', start: -1, depth: 0 }];
  let backtick: Frame | null = null;
  const joins = new Set<number>();
  const textBefore = (end: number): string => {
    let text = template.slice(0, end).replace(/[ \t]+$/, '');
    while (joins.has(text.length)) text = text.slice(0, -2).replace(/[ \t]+$/, '');
    return text;
  };
  let heredoc: { word: string; tabs: boolean; quoted: boolean } | null = null;
  let out = '';
  let i = 0;

  while (i < template.length) {
    const top = frames[frames.length - 1];
    const token = stickyMatch(TOKEN, template, i);
    if (token) {
      const name = token[1];
      const value = refs.value(name);
      if (value && inArithmetic(frames)) {
        if (!NUMBER.test(value.trim())) throw valueAsCommand(name.trim());
        out += value.trim();
      } else if (value) {
        const bare = top.quote === '' || top === backtick;
        if ((bare || top.start === i - 1) && startsPosixCommand(textBefore(bare ? i : top.start), backtick !== null)) {
          throw valueAsCommand(name.trim());
        }
        out += refs.fill(name, (variable) => {
          if (top.quote === '"') return `""$${variable}""`;
          if (top.quote === "'") return `'"$${variable}"'`;
          return top.quote === "$'" ? `'"$${variable}"$'` : `"$${variable}"`;
        });
      }
      i += token[0].length;
      continue;
    }

    const ch = template[i];
    const next = template[i + 1] ?? '';
    if (ch === '\\' && top.quote !== "'") {
      const escaped = next === '{' && template[i + 2] === '{' ? '' : next;
      out += escaped ? ch + escaped : '';
      i += 1 + escaped.length;
      if (next === '\n' && !/#[^\n]*$/.test(template.slice(0, i - 1))) joins.add(i);
      continue;
    }
    if (top.quote !== '"' && top.quote !== '') {
      out += ch;
      i++;
      if (ch === "'") frames.pop();
      continue;
    }
    if (ch === '`') backtick = backtick ? null : top;
    if (ch === '$' && (next === '(' || next === '[')) {
      out += ch + next;
      i += 2;
      frames.push({ quote: '', start: -1, close: next === '(' ? ')' : ']', arithmetic: next === '[' || template[i] === '(', depth: 0 });
      continue;
    }
    if (top.quote === '"') {
      out += ch;
      i++;
      if (ch === '"') frames.pop();
      continue;
    }

    const arithmetic = inArithmetic(frames);
    const comment = arithmetic ? null : stickyMatch(COMMENT, template, i);
    if (comment) {
      out += refs.fillAll(comment[0], inBraces);
      i += comment[0].length;
      continue;
    }
    const opened = !arithmetic && ch === '<' && template[i - 1] !== '<' ? stickyMatch(HEREDOC, template, i) : null;
    if (opened) {
      heredoc = { word: opened[3], tabs: opened[1] === '-', quoted: opened[2] !== '' };
      out += `<<${opened[1]}${opened[3]}`;
      i += opened[0].length;
      continue;
    }
    out += ch;
    i++;
    if (ch === '\n' && heredoc) {
      const { word, tabs, quoted } = heredoc;
      heredoc = null;
      const body = i;
      while (i < template.length) {
        const end = template.indexOf('\n', i);
        const line = template.slice(i, end === -1 ? undefined : end + 1);
        const lineStart = i;
        i += line.length;
        const text = line.replace(/\n$/, '');
        if ((tabs ? text.replace(/^\t+/, '') : text) === word) {
          out += line;
          break;
        }
        for (const match of quoted ? [] : line.matchAll(/\{\{([^}]+)\}\}/g)) {
          const value = refs.value(match[1]);
          if (value) refuseInHeredoc(template.slice(body, lineStart + match.index), match[1].trim(), value);
        }
        out += refs.fillAll(line, inBraces, quoted ? (piece) => piece.replace(/[\\$`]/g, '\\$&') : undefined);
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      const ansi = ch === "'" && template[i - 2] === '$';
      frames.push({ quote: ansi ? "$'" : ch, start: i - 1, depth: 0 });
    } else if (ch === '(' && next === '(' && !arithmetic) {
      frames.push({ quote: '', start: -1, close: ')', arithmetic: true, depth: 0 });
    } else if (top.close && ch === (top.close === ')' ? '(' : '[')) {
      top.depth++;
    } else if (ch === top.close) {
      if (top.depth-- === 0) frames.pop();
    }
  }
  return { command: out, env: refs.env };
}

const SINGLE = "'‘’‚‛";
const DOUBLE = '"“”„';
const PS_SINGLE_HERE = new RegExp(`@[${SINGLE}][ \\t]*\\r?\\n([\\s\\S]*?)\\r?\\n[${SINGLE}]@`, 'y');
const PS_DOUBLE_HERE = new RegExp(`@[${DOUBLE}][ \\t]*\\r?\\n[\\s\\S]*?\\r?\\n[${DOUBLE}]@`, 'y');
const PS_SINGLE = new RegExp(`[${SINGLE}]((?:[^${SINGLE}]|[${SINGLE}]{2})*)[${SINGLE}]`, 'y');
const PS_WORD = new RegExp(`(?:\\{\\{[^}]+\\}\\}|[^\\s;|&(){},\`${SINGLE}${DOUBLE}])+`, 'y');

const inEnv = (variable: string): string => `\${env:${variable}}`;

export function fillPowerShell(template: string, valueOf: ValueOf): FilledShellCommand {
  const refs = new References(valueOf);
  const lone = /^\s*\{\{([^}]+)\}\}\s*$/.exec(template);
  if (lone) throw valueAsCommand(lone[1].trim());
  const frames: Frame[] = [{ quote: '', start: -1, depth: 0 }];
  let out = '';
  let i = 0;

  while (i < template.length) {
    const top = frames[frames.length - 1];
    const ch = template[i];
    const next = template[i + 1] ?? '';
    const token = stickyMatch(TOKEN, template, i);

    if (token && top.quote === '"') {
      out += refs.fill(token[1], inEnv);
      i += token[0].length;
      continue;
    }
    if (token) {
      const word = stickyMatch(PS_WORD, template, i)?.[0] ?? token[0];
      const startsWord = i === 0 || /[\s;|&(){},=[]/.test(template[i - 1]);
      const whole = startsWord && !NUMBER.test(refs.value(token[1])) ? word : token[0];
      out += whole === token[0] ? refs.fill(token[1], (variable) => `"${inEnv(variable)}"`) : `"${refs.fillAll(whole, inEnv)}"`;
      i += whole.length;
      continue;
    }
    if (ch === '`') {
      const escaped = next === '{' && template[i + 2] === '{' ? '' : next;
      out += ch + escaped;
      i += 1 + escaped.length;
      continue;
    }
    if (ch === '$' && next === '(') {
      out += '$(';
      i += 2;
      frames.push({ quote: '', start: -1, close: ')', depth: 0 });
      continue;
    }
    if (top.quote === '"') {
      out += ch;
      i++;
      if (!DOUBLE.includes(ch)) continue;
      if (next && DOUBLE.includes(next)) {
        out += next;
        i++;
      } else {
        frames.pop();
      }
      continue;
    }

    const comment = stickyMatch(COMMENT, template, i);
    if (comment) {
      out += refs.fillAll(comment[0], inEnv);
      i += comment[0].length;
      continue;
    }
    const singleHere = stickyMatch(PS_SINGLE_HERE, template, i);
    const single = singleHere ?? stickyMatch(PS_SINGLE, template, i);
    if (single) {
      const body = singleHere ? single[1] : single[1].replace(new RegExp(`([${SINGLE}])[${SINGLE}]`, 'g'), '$1');
      const special = singleHere ? /[`$]/g : new RegExp(`[\`$${DOUBLE}]`, 'g');
      const rewritten = refs.fillAll(body, inEnv, (piece) => piece.replace(special, '`$&'));
      if (!single[0].includes('{{')) out += single[0];
      else out += singleHere ? `@"\n${rewritten}\n"@` : `"${rewritten}"`;
      i += single[0].length;
      continue;
    }
    const doubleHere = stickyMatch(PS_DOUBLE_HERE, template, i);
    if (doubleHere) {
      out += refs.fillAll(doubleHere[0], inEnv);
      i += doubleHere[0].length;
      continue;
    }
    out += ch;
    i++;
    if (DOUBLE.includes(ch)) {
      frames.push({ quote: '"', start: i - 1, depth: 0 });
    } else if (top.close && ch === '(') {
      top.depth++;
    } else if (top.close && ch === ')') {
      if (top.depth-- === 0) frames.pop();
    }
  }
  return { command: out, env: refs.env };
}
