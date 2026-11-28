import { PROVIDER_ALIASES } from '../providerCommands';
import type { ResolvedProviderCommand } from '../providerCommands';

/** `/pair <code>`: an unpaired person's private chat pairs with a code from the settings page. */
export const BOT_PAIR_COMMAND = 'pair';
export const BOT_HELP_COMMAND = 'help';

const COMMAND_PATTERN = /^\/([a-z][a-z0-9_]{0,31})(?:\s+([\s\S]*))?$/i;

/**
 * The forms a CJK keyboard types: a full-width "／" (its default slash), or the name run straight
 * into Chinese, Japanese or Korean with no space, or into the full-width punctuation such a
 * keyboard types next (a separating colon or comma is dropped, a quote is kept). Taken only for a name the
 * bot really has (`isKnown`), so text that merely starts with a slash stays text.
 */
const LOOSE_COMMAND_PATTERN = /^[/／]([a-z][a-z0-9_]{0,31})(?:\s+|[：，、:,]\s*|(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}「『（(“"])|$)([\s\S]*)$/iu;

export interface BotCommand {
  name: string;
  argument: string;
}

/**
 * A typed `/command argument` line, the name lowercased; null for anything else. With `isKnown`,
 * the full-width slash and a name followed directly by CJK count too, for the names it accepts.
 */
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

/** Unix's top-level folders: "/tmp what is this folder" asks about a folder, it types no command. */
const PATH_ROOTS: ReadonlySet<string> = new Set([
  'bin', 'boot', 'dev', 'etc', 'home', 'lib', 'mnt', 'opt', 'proc', 'root', 'sbin', 'srv', 'sys', 'tmp', 'usr', 'var',
]);

/**
 * A line that starts with a file path rather than a command: its first word goes on with another
 * "/" or a "." ("/usr/local/bin", "/etc/hosts"), or is a Unix top-level folder. Only asked once no
 * command of the bot matched, so it never takes a real command's place: such a line is a question
 * for the agent, not an unknown command or a "how to ask" reply.
 */
export function looksLikePath(text: string): boolean {
  const head = /^[/／](\S+)/.exec(text.trim())?.[1];
  if (!head) return false;
  if (/^[\w~-]+[/\\.]/.test(head)) return true;
  return PATH_ROOTS.has(head.toLowerCase());
}

/** The code of a `/pair <code>` line ('' when it has none or several words); null for any other line. */
export function parsePairCommand(text: string): string | null {
  const command = parseBotCommand(text);
  if (!command || command.name !== BOT_PAIR_COMMAND) return null;
  return /^\S+$/.test(command.argument) ? command.argument : '';
}

export function isHelpCommand(command: BotCommand): boolean {
  return command.name === BOT_HELP_COMMAND;
}

/** Pairing and help are never a model's command, nor is any name the platform keeps for itself. */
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
