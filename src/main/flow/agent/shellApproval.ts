import { AGENT_ASK_TOOL } from '../../../shared/types';
import type { BotPlatform } from '../../../shared/types';
import { UNSEEN_CHARACTER } from '../../../shared/agentStepLabel';
import { DISCORD_MESSAGE_MAX, LINE_TEXT_MAX, SLACK_MESSAGE_MAX, TELEGRAM_MESSAGE_MAX } from '../../../shared/botMessageLimits';
import { discordVerbatim } from '../../../shared/botVerbatim';
import { hiddenShellCharacter } from '../../../shared/shellHiddenCharacter';

export { withoutUnseen } from '../../../shared/agentStepLabel';

export const SHELL_COMMAND_MAX = 8_000;

export function shellLengthDenyReason(command: string): string | null {
  if (command.length <= SHELL_COMMAND_MAX) return null;
  return `refused: the command is ${command.length} characters, over the ${SHELL_COMMAND_MAX}-character limit, so it was not shown to the user and did not run. Split the work into shorter commands and send them one at a time.`;
}

export const BOT_QUESTION_TEXT_MAX = Math.min(TELEGRAM_MESSAGE_MAX, LINE_TEXT_MAX);

export const BOT_QUESTION_MAX: Readonly<Record<BotPlatform, number>> = {
  telegram: BOT_QUESTION_TEXT_MAX,
  line: BOT_QUESTION_TEXT_MAX,
  lineSelf: BOT_QUESTION_TEXT_MAX,
  discord: DISCORD_MESSAGE_MAX,
  slack: SLACK_MESSAGE_MAX,
};

export const BOT_QUESTION_HINT_RESERVE = 200;

const WRITTEN_OUT: Record<string, string> = { '\n': '\\n', '\r': '\\r', '\t': '\\t' };

export function writeOutUnseen(text: string): string {
  return text.replace(UNSEEN_CHARACTER, (char) => WRITTEN_OUT[char]
    ?? `\\u${(char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`);
}

const KNOWN_UNIX_SHELLS = new Set(['sh', 'bash', 'zsh', 'fish', 'pwsh', 'powershell', 'cmd']);

export function shellTextDenyReason(config: Record<string, string>, platform: NodeJS.Platform): string | null {
  for (const [field, value] of [['command', config.command ?? ''], ['shell', config.shell ?? '']] as const) {
    const hidden = hiddenShellCharacter(value);
    if (hidden) {
      return `refused: the ${field} contains an invisible or text-direction control character (${hidden}), so what the user would approve is not what would run. Write it again with plain visible characters only.`;
    }
  }
  if (platform === 'win32') return null;
  const shell = (config.shell ?? '').trim();
  if (!shell || shell === 'auto') return null;
  const name = shell.split('/').pop() ?? '';
  if (KNOWN_UNIX_SHELLS.has(name)) return null;
  return `refused: "shell" must be one of ${[...KNOWN_UNIX_SHELLS].join(', ')} (a name or a path to one), or blank for the default. To run another program, call it inside the command.`;
}

export const SHELL_WAIT_MAX_SECONDS = 30;

const WAIT_PATTERNS: ReadonlyArray<{ re: RegExp; seconds: (match: RegExpExecArray) => number }> = [
  { re: /\bstart-sleep\b(?:\s+-s(?:econds)?)?\s+(\d+(?:\.\d+)?)/gi, seconds: (m) => Number(m[1]) },
  { re: /\bstart-sleep\s+-m(?:illiseconds)?\s+(\d+)/gi, seconds: (m) => Number(m[1]) / 1_000 },
  { re: /\bsleep\s+(\d+(?:\.\d+)?)([smhd]?)\b/gi, seconds: (m) => Number(m[1]) * ({ '': 1, s: 1, m: 60, h: 3_600, d: 86_400 }[m[2].toLowerCase()] ?? 1) },
  { re: /\btimeout(?:\.exe)?\s+\/t\s+(\d+)/gi, seconds: (m) => Number(m[1]) },
];

export function shellWaitDenyReason(command: string): string | null {
  for (const { re, seconds } of WAIT_PATTERNS) {
    for (const match of command.matchAll(re)) {
      if (seconds(match) > SHELL_WAIT_MAX_SECONDS) {
        return `refused: the command waits ${match[0].trim()}, and a run cannot wait that long. To do something LATER, save a one-time flow with "build_flow" (put the time in the goal) — it runs by itself at that moment.`;
      }
    }
  }
  return null;
}

export function fencedCommand(command: string): string {
  const longestRun = Math.max(0, ...(command.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(Math.max(3, longestRun + 1));
  return `${fence}\n${command}\n${fence}`;
}

export function numberedQuestion(question: string, choices: readonly string[]): string {
  if (choices.length === 0) return question;
  return `${question}\n\n${choices.map((choice, index) => `${index + 1}. ${choice}`).join('\n')}`;
}

export function questionOverflow(text: ShellApprovalText, bot: BotPlatform = 'telegram'): number {
  const shown = numberedQuestion(text.question, text.choices);
  return (bot === 'discord' ? discordVerbatim(shown) : shown).length + BOT_QUESTION_HINT_RESERVE - BOT_QUESTION_MAX[bot];
}

export function chatQuestionRefusal(command: string, text: ShellApprovalText, bot?: BotPlatform): string | null {
  const over = questionOverflow(text, bot);
  if (over <= 0) return null;
  const room = Math.max(0, command.length - over);
  return `refused: the command is too long to show in full in the chat message that asks the user to approve it. Keep it under ${room} characters, or split the work into shorter commands.`;
}

export const SHELL_APPROVAL_COMMAND_KEY = 'shellCommand';
export const SHELL_APPROVAL_SHELL_KEY = 'shellName';
export const SHELL_APPROVAL_ALWAYS_KEY = 'shellAlways';

export interface ShellApprovalText {
  question: string;
  choices: [string, string] | [string, string, string];
}

interface AskRecord {
  tool: string;
  config: Record<string, string>;
  observation: string;
}

export interface PendingShell {
  command: string;
  shell: string;
}

export function shellApprovalOf(entry: AskRecord): PendingShell | null {
  if (entry.tool !== AGENT_ASK_TOOL) return null;
  const command = entry.config[SHELL_APPROVAL_COMMAND_KEY];
  if (typeof command !== 'string' || !command) return null;
  return { command, shell: entry.config[SHELL_APPROVAL_SHELL_KEY] ?? '' };
}

export function shellApprovalConfig(text: ShellApprovalText, pending: PendingShell): Record<string, string> {
  return {
    question: text.question,
    choices: JSON.stringify(text.choices),
    [SHELL_APPROVAL_COMMAND_KEY]: pending.command,
    ...(pending.shell ? { [SHELL_APPROVAL_SHELL_KEY]: pending.shell } : {}),
    ...(text.choices.length === 3 ? { [SHELL_APPROVAL_ALWAYS_KEY]: '1' } : {}),
  };
}

function readChoices(config: Record<string, string>): string[] {
  try {
    const parsed: unknown = JSON.parse(config.choices ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((choice): choice is string => typeof choice === 'string') : [];
  } catch {
    return [];
  }
}

export function isShellApproved(entry: AskRecord): boolean {
  const [run] = readChoices(entry.config);
  const answer = entry.observation.trim();
  if (!run || !answer) return false;
  return answer === run || answer === `1. ${run}`;
}

export function isShellAlwaysApproved(entry: AskRecord): boolean {
  if (entry.config[SHELL_APPROVAL_ALWAYS_KEY] !== '1') return false;
  const choices = readChoices(entry.config);
  const answer = entry.observation.trim();
  if (choices.length !== 3 || !answer) return false;
  return answer === choices[1] || answer === `2. ${choices[1]}`;
}

export function choiceAsStored(choice: string): string {
  return choice.replace(/-->/g, '--');
}

export function isChoicePick(entry: AskRecord): boolean {
  const answer = entry.observation.trim().replace(/^0+(?=\d+\.\s)/, '');
  if (!answer) return false;
  return readChoices(entry.config).some((choice, index) =>
    [choice, choiceAsStored(choice)].some((form) => answer === form.trim() || answer === `${index + 1}. ${form}`.trim()));
}

export function declinedShellObservation(answer: string): string {
  const said = answer.trim() ? ` Their reply: "${answer.trim()}".` : '';
  return `The user did not approve running this command, so it did not run.${said} Do not send it again — follow their reply, take a different approach, or finish.`;
}

export const SHELL_NO_LONGER_ALLOWED = 'The command did not run: running commands is no longer allowed for this account. Do not try shell again — answer with what you have.';

export const CONNECTOR_APPROVAL_SERVER_KEY = 'mcpServerId';
export const CONNECTOR_APPROVAL_TOOL_KEY = 'mcpTool';
export const CONNECTOR_APPROVAL_ARGS_KEY = 'mcpArguments';
export const CONNECTOR_APPROVAL_STANDS_KEY = 'mcpStandsFor';

export interface PendingConnectorChange {
  serverId: string;
  name: string;
  arguments: Record<string, unknown>;
  standsFor?: string;
}

export function connectorApprovalOf(entry: AskRecord): PendingConnectorChange | null {
  if (entry.tool !== AGENT_ASK_TOOL) return null;
  const serverId = entry.config[CONNECTOR_APPROVAL_SERVER_KEY];
  const name = entry.config[CONNECTOR_APPROVAL_TOOL_KEY];
  if (!serverId || !name) return null;
  try {
    const parsed: unknown = JSON.parse(entry.config[CONNECTOR_APPROVAL_ARGS_KEY] ?? '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const standsFor = entry.config[CONNECTOR_APPROVAL_STANDS_KEY];
    return { serverId, name, arguments: parsed as Record<string, unknown>, ...(standsFor ? { standsFor } : {}) };
  } catch {
    return null;
  }
}

export function connectorApprovalConfig(text: ShellApprovalText, pending: PendingConnectorChange): Record<string, string> {
  return {
    question: text.question,
    choices: JSON.stringify(text.choices),
    [CONNECTOR_APPROVAL_SERVER_KEY]: pending.serverId,
    [CONNECTOR_APPROVAL_TOOL_KEY]: pending.name,
    [CONNECTOR_APPROVAL_ARGS_KEY]: JSON.stringify(pending.arguments),
    ...(pending.standsFor ? { [CONNECTOR_APPROVAL_STANDS_KEY]: pending.standsFor } : {}),
  };
}

export function declinedConnectorObservation(answer: string): string {
  const said = answer.trim() ? ` Their reply: "${answer.trim()}".` : '';
  return `The user did not approve this change, so it was not made.${said} Do not propose it again — follow their reply, take a different approach, or finish.`;
}

export const CONNECTOR_CHANGE_NO_LONGER_ALLOWED = 'The change was not made: this connector is no longer available to this run. Do not try it again — answer with what you have.';

export const FLOW_APPROVAL_KEY = 'flowApproval';

export function isFlowApproval(entry: AskRecord): boolean {
  return entry.tool === AGENT_ASK_TOOL && entry.config[FLOW_APPROVAL_KEY] === '1';
}

export function flowApprovalConfig(text: ShellApprovalText): Record<string, string> {
  return { question: text.question, choices: JSON.stringify(text.choices), [FLOW_APPROVAL_KEY]: '1' };
}

export function declinedFlowObservation(answer: string): string {
  const said = answer.trim() ? ` Their reply: "${answer.trim()}".` : '';
  return `The user did not approve saving this flow, so nothing was saved.${said} Do not build it again unasked — follow their reply (change it with what they said, or finish).`;
}

export function isRefusedByUser({ observation }: Pick<AskRecord, 'observation'>): boolean {
  return /^(?:ERROR: The user declined |The user did not approve )/.test(observation);
}

export const FLOW_SAVE_NO_LONGER_ALLOWED = 'Nothing was saved: this account may no longer save flows from the chat. Do not try again — tell the user to save it from the desktop.';

export function isModelQuestion(entry: AskRecord): boolean {
  return entry.tool === AGENT_ASK_TOOL && shellApprovalOf(entry) === null && connectorApprovalOf(entry) === null && !isFlowApproval(entry);
}
