import { BUILTIN_STOP_COMMAND } from '../../shared/types';
import { PAIRING_CODE_LENGTH } from '../pairingCodes';
import { PROVIDER_ALIASES } from '../providerCommands';
import type { ResolvedProviderCommand } from '../providerCommands';

export const BOT_PAIR_COMMAND = 'pair';
const BARE_PAIR_PATTERN = new RegExp(`^${BOT_PAIR_COMMAND}\\s+([a-z0-9]{${PAIRING_CODE_LENGTH}})$`, 'i');
export const BOT_HELP_COMMAND = 'help';

const COMMAND_PATTERN = /^\/([a-z][a-z0-9_]{0,31})(?:\s+([\s\S]*))?$/i;

const LOOSE_COMMAND_PATTERN = /^[/／]([a-z][a-z0-9_]{0,31})(?:\s+|[：，、:,]\s*|(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}「『（(“"])|$)([\s\S]*)$/iu;

export interface BotCommand {
  name: string;
  argument: string;
}

export function parseBotCommand(text: string, isKnown?: (name: string) => boolean): BotCommand | null {
  const trimmed = text.trim();
  const match = COMMAND_PATTERN.exec(trimmed);
  if (match) return { name: match[1].toLowerCase(), argument: (match[2] ?? '').trim() };
  if (!isKnown) return null;
  const loose = LOOSE_COMMAND_PATTERN.exec(trimmed);
  if (!loose) return null;
  const name = loose[1].toLowerCase();
  return isKnown(name) ? { name, argument: (loose[2] ?? '').trim() } : null;
}

const PATH_ROOTS: ReadonlySet<string> = new Set([
  'bin', 'boot', 'dev', 'etc', 'home', 'lib', 'mnt', 'opt', 'proc', 'root', 'sbin', 'srv', 'sys', 'tmp', 'usr', 'var',
]);

export function looksLikePath(text: string): boolean {
  const head = /^[/／](\S+)/.exec(text.trim())?.[1];
  if (!head) return false;
  if (/^[\w~-]+[/\\.]/.test(head)) return true;
  return PATH_ROOTS.has(head.toLowerCase());
}

export function parsePairCommand(text: string, { bare = false }: { bare?: boolean } = {}): string | null {
  const shown = bare ? BARE_PAIR_PATTERN.exec(text.trim()) : null;
  if (shown) return shown[1].toUpperCase();
  const command = parseBotCommand(text);
  if (!command || command.name !== BOT_PAIR_COMMAND) return null;
  return /^\S+$/.test(command.argument) ? command.argument : '';
}

export function isStopLine(text: string): boolean {
  return parseBotCommand(text, (name) => name === BUILTIN_STOP_COMMAND)?.name === BUILTIN_STOP_COMMAND;
}

export function stopReaches({ redelivered, sentAt }: { redelivered?: true; sentAt?: number }): number {
  return redelivered ? sentAt ?? Infinity : Infinity;
}

export function isHelpCommand(command: BotCommand): boolean {
  return command.name === BOT_HELP_COMMAND;
}

function isReserved(name: string, reserved: ReadonlySet<string>): boolean {
  return name === BOT_PAIR_COMMAND || name === BOT_HELP_COMMAND || reserved.has(name);
}

export function resolveProviderTarget(
  command: BotCommand,
  providers: ResolvedProviderCommand[],
  reserved: ReadonlySet<string> = new Set(),
): ResolvedProviderCommand | null {
  if (isReserved(command.name, reserved)) return null;
  return providers.find((spec) => spec.command === command.name) ?? null;
}

export function resolveProviderAlias(
  command: BotCommand,
  providers: ResolvedProviderCommand[],
  reserved: ReadonlySet<string> = new Set(),
): ResolvedProviderCommand | null {
  if (isReserved(command.name, reserved)) return null;
  const provider = PROVIDER_ALIASES[command.name];
  if (!provider) return null;
  return providers.find((spec) => spec.provider === provider) ?? null;
}

export function listProviderCommands(providers: ResolvedProviderCommand[]): string {
  return providers.map((spec) => `/${spec.command}`).join('  ');
}
