export interface TrustedCommand {
  program: string;
  verb: string;
  options: string[];
  addedAt: string;
}

export const TRUSTED_COMMANDS_MAX = 200;
export const TRUSTED_OPTIONS_MAX = 64;

const VERB = /^[a-z][a-z0-9-]{0,31}$/;
export const OPTION_NAME = /^(?:--?[A-Za-z0-9?][A-Za-z0-9._+-]{0,63}|--|\/[A-Za-z?][A-Za-z0-9_-]{0,63})$/;

export function sameTrustedProgram(a: string, b: string, platform: string): boolean {
  return platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

export function sameTrustedCommand(
  a: Pick<TrustedCommand, 'program' | 'verb'>,
  b: Pick<TrustedCommand, 'program' | 'verb'>,
  platform: string,
): boolean {
  return a.verb === b.verb && sameTrustedProgram(a.program, b.program, platform);
}

export function trustedCommandCovers(
  entry: Pick<TrustedCommand, 'program' | 'verb' | 'options'>,
  key: Pick<TrustedCommand, 'program' | 'verb' | 'options'>,
  platform: string,
): boolean {
  return sameTrustedCommand(entry, key, platform) && key.options.every((option) => entry.options.includes(option));
}

export function mergedOptions(a: readonly string[], b: readonly string[]): string[] {
  return [...new Set([...a, ...b])].slice(0, TRUSTED_OPTIONS_MAX);
}

export function trustedProgramName(program: string): string {
  const base = program.split(/[\\/]/).pop() ?? program;
  return base.replace(/\.(exe|com)$/i, '');
}

export function trustedCommandLabel(entry: Pick<TrustedCommand, 'program' | 'verb' | 'options'>): string {
  return [trustedProgramName(entry.program), entry.verb, ...entry.options].filter(Boolean).join(' ');
}

export function normalizeTrustedCommands(raw: unknown, platform: string): TrustedCommand[] {
  if (!Array.isArray(raw)) return [];
  const out: TrustedCommand[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const { program, verb, options, addedAt } = item as Record<string, unknown>;
    if (typeof program !== 'string' || !isAbsoluteProgram(program, platform)) continue;
    if (typeof verb !== 'string' || (verb !== '' && !VERB.test(verb))) continue;
    const entry: TrustedCommand = {
      program,
      verb,
      options: normalizeOptions(options, platform),
      addedAt: typeof addedAt === 'string' ? addedAt : '',
    };
    if (out.some((existing) => sameTrustedCommand(existing, entry, platform))) continue;
    out.push(entry);
    if (out.length >= TRUSTED_COMMANDS_MAX) break;
  }
  return out;
}

function normalizeOptions(raw: unknown, platform: string): string[] {
  if (!Array.isArray(raw)) return [];
  const valid = raw.filter((option): option is string => typeof option === 'string'
    && OPTION_NAME.test(option)
    && (platform === 'win32' || !option.startsWith('/')));
  return mergedOptions(valid, []);
}

function isAbsoluteProgram(program: string, platform: string): boolean {
  if (program.length > 1_024 || /[\0\r\n]/.test(program)) return false;
  return platform === 'win32' ? /^[A-Za-z]:\\/.test(program) : program.startsWith('/');
}
