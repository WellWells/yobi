import * as path from 'node:path';
import { outsideShellVariables } from '../../shared/templateVariables';
import { systemShellPath } from '../shell/defaultShell';
import { fillPosix, fillPowerShell, valueAsCommand } from './shellReferences';
import { FlowUserError } from './userError';

export type ShellSyntax = 'cmd' | 'powershell' | 'posix';

export interface FilledShellCommand {
  command: string;
  env: Record<string, string>;
}

export function stepShell(config: Record<string, string>): { path: string; syntax: ShellSyntax } {
  if (process.platform === 'win32') {
    const syntax = (config.shell ?? config.windowsShell ?? 'cmd').toLowerCase() === 'powershell' ? 'powershell' : 'cmd';
    return { path: systemShellPath(syntax), syntax };
  }
  const selected = config.shell ?? config.unixShell;
  const file = selected && selected !== 'auto'
    ? selected
    : process.env.SHELL ?? (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash');
  return { path: file, syntax: path.posix.basename(file).startsWith('pwsh') ? 'powershell' : 'posix' };
}

export const SHELL_ENV_KEY = '__shellEnv';

export function shellEnvOf(config: Record<string, string>): Record<string, string> {
  return config[SHELL_ENV_KEY] ? JSON.parse(config[SHELL_ENV_KEY]) as Record<string, string> : {};
}

function unsafeValue(name: string): FlowUserError {
  return new FlowUserError('flow.error.shellValueUnsafe', { name }, `The value of {{${name}}} holds characters cmd would read as part of the command`);
}

export function fillShellCommand(template: string, syntax: ShellSyntax, valueOf: (name: string) => string): FilledShellCommand {
  const outside = new Set(outsideShellVariables(template));
  const own = template.replace(/\{\{([^}]+)\}\}/g, (whole, name: string) => (outside.has(name.trim()) ? whole : valueOf(name.trim())));
  if (outside.size === 0) return { command: own, env: {} };
  if (syntax === 'cmd') return { command: fillCmd(own, valueOf), env: {} };
  return (syntax === 'powershell' ? fillPowerShell : fillPosix)(own, valueOf);
}

const RUNS_ITS_TEXT = /\b(?:eval|iex|invoke-expression|ssh|wsl|(?:ba|z|da|fi|k)?sh(?:\.exe)?\s+-\w*c|cmd(?:\.exe)?\s+\/\w|(?:powershell|pwsh)(?:\.exe)?|python[\d.]*(?:\.exe)?\s+-c|(?:node|perl|ruby)(?:\.exe)?\s+-e)\b/i;

export function variableRunAsCommand(config: Record<string, string>): string | null {
  const command = config.command ?? '';
  const [first] = outsideShellVariables(command);
  if (!first) return null;
  if (RUNS_ITS_TEXT.test(command)) return first;
  try {
    fillShellCommand(command, stepShell(config).syntax, () => '1');
    return null;
  } catch (err) {
    return err instanceof FlowUserError ? err.vars.name ?? first : first;
  }
}

const CMD_VARIABLES = new Set(['CD', 'DATE', 'TIME', 'RANDOM', 'ERRORLEVEL', 'CMDEXTVERSION', 'CMDCMDLINE', 'HIGHESTNUMANODENUMBER', 'PATHEXT', 'PROMPT', 'COMSPEC']);

function expandedVariables(text: string): number {
  const defined = new Set([...CMD_VARIABLES, ...Object.keys(process.env).map((name) => name.toUpperCase())]);
  return [...text.matchAll(/%(?=([^%:]+)[%:])/g)].filter((match) => defined.has(match[1].toUpperCase())).length;
}

const CMD_PRINTS = /^[\s@]*(?:(?:echo|title|rem|msg|set)(?=\s|$)|echo[.:;,(])/i;

function startsCmdCommand(text: string): boolean {
  if (/(?:\^[&|(]|[<>]&|\bin\s*\()$/i.test(text)) return false;
  return /(?:^|[&|(\r\n]|\)\s*(?:do|else))$/i.test(text);
}

const CMD_ARGUMENTS = /^[\s@]*(?!(?:call|cmd|do|else|for|forfiles|if|in|start)\b)[\w.:\\-]+\s/i;

function hasArguments(command: string): boolean {
  return CMD_ARGUMENTS.test(command) && (CMD_PRINTS.test(command) || !RUNS_ITS_TEXT.test(command));
}

const CMD_GLUED = /^[\s@]*(?:"[^"]*|[^\s,;=/"]+)$|[\s@]echo[.:\\][^\s,;=/"]*$/i;

function fillCmd(template: string, valueOf: (name: string) => string): string {
  const hasBlock = template.includes('(');
  const token = /\{\{([^}]+)\}\}/y;
  let out = '';
  let written = '';
  let percentName = '';
  let quoteAt = -1;
  let segment = 0;
  let commandStart = 0;
  let textParen = -1;
  let redirect = -1;
  let valueEnd = -1;
  let i = 0;
  const quoteMark = (): void => {
    if (out.length === valueEnd) out += /\\*$/.exec(out)?.[0] ?? '';
    out += '"';
  };

  while (i < template.length) {
    token.lastIndex = i;
    const match = token.exec(template);
    if (match) {
      const name = match[1].trim();
      const value = valueOf(name).replace(/[\r\n]+$/, '');
      const quoted = quoteAt !== -1;
      if (value) {
        const before = template.slice(0, quoted ? quoteAt : i).replace(/[ \t@]+$/, '');
        if ((!quoted || quoteAt === i - 1) && before.length !== textParen && startsCmdCommand(before)) throw valueAsCommand(name);
        if (value.includes('\\') && value.includes('..') && CMD_GLUED.test(template.slice(segment, i).replace(/\{\{[^}]+\}\}/g, ''))) throw valueAsCommand(name);
        if (/["\r\n\0]/.test(value) || (!quoted && /(?:^|[^^])(?:\^\^)*\^$/.test(template.slice(segment, i)))) throw unsafeValue(name);
        if (value.includes('%')) percentName ||= name;
        const prints = CMD_PRINTS.test(template.slice(segment, i));
        const needsQuotes = !quoted && (/[&|<>^]/.test(value) || (prints ? hasBlock && /[()]/.test(value) : /[\s()]/.test(value)));
        out += needsQuotes ? `"${value}` : value;
        valueEnd = out.length;
        if (needsQuotes) quoteMark();
      }
      i += match[0].length;
      continue;
    }
    const ch = template[i];
    if (ch === '"') quoteMark();
    else out += ch;
    written += ch;
    i++;
    if (quoteAt !== -1) {
      if (ch === '"' || ch === '\n') quoteAt = -1;
    } else if (ch === '"') {
      quoteAt = i - 1;
    } else if (ch === '^' && template[i] !== '{') {
      out += template[i] ?? '';
      written += template[i] ?? '';
      i++;
    } else if (ch === '<' || ch === '>') {
      redirect = i;
    } else if (/[()]/.test(ch) && commandStart !== -1 && hasArguments(template.slice(commandStart, i - 1))) {
      textParen = i;
    } else if (/[&|()\r\n]/.test(ch)) {
      segment = i;
      if (!/[&|]/.test(ch)) commandStart = -1;
      else if (commandStart !== -1 && redirect !== i - 1) commandStart = i;
    }
  }
  if (expandedVariables(out) > expandedVariables(written)) {
    throw unsafeValue(percentName || outsideShellVariables(template)[0]);
  }
  return out;
}
