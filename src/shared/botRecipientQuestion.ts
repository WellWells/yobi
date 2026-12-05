import { BOT_PLATFORM_NAMES } from './types';
import type { BotPlatform, FlowAssessment, TriggerType } from './types';
import { PLATFORM_ORDER, connectedPlatforms, namedIn, pairedEntries, saysEveryone, saysForMe } from './botRecipients';
import type { RecipientDirectory } from './botRecipients';

const BOT_COMMAND_TRIGGER: TriggerType = 'bot';

const PLATFORM_WORDS: Readonly<Record<BotPlatform, RegExp>> = {
  telegram: /telegram|電報|电报|(?<![a-z])tg(?![a-z])/i,
  line: /(?<![a-z])line(?![a-z])(?!\s*(?:pc|電腦版|电脑版))/i,
  discord: /discord/i,
  slack: /slack/i,
  lineSelf: /(?<![a-z])line\s*(?:pc|電腦版|电脑版)/i,
};

function platformsFromWords(words: string, dir: RecipientDirectory): BotPlatform[] {
  const named = PLATFORM_ORDER.filter((platform) => PLATFORM_WORDS[platform].test(words));
  return named.length === 1 ? named : connectedPlatforms(dir);
}

export interface RecipientWording {
  question: (choices: string) => string;
  self: (name: string) => string;
  chat: (name: string) => string;
  everyone: string;
  separator: string;
}

const MAX_CHOICES = 6;

export function recipientQuestion(
  skills: readonly string[],
  trigger: TriggerType,
  words: string,
  dir: RecipientDirectory,
  wording: RecipientWording,
): string | null {
  if (!skills.includes('bot') || trigger === BOT_COMMAND_TRIGGER) return null;
  const platforms = platformsFromWords(words, dir);
  const pool = pairedEntries(dir).filter((entry) => platforms.includes(entry.platform));
  const people = pool.filter((entry) => entry.kind === 'person');
  if (people.length <= 1) return null;
  const nameable = dir.entries.filter((entry) => platforms.includes(entry.platform));
  if (saysEveryone(words) || namedIn(words, nameable).length === 1) return null;
  if (saysForMe(words) && people.filter((entry) => entry.self).length === 1) return null;

  const ordered = [...people.filter((entry) => entry.self), ...people.filter((entry) => !entry.self), ...pool.filter((entry) => entry.kind === 'chat')];
  const choices = ordered.slice(0, MAX_CHOICES).map((entry) => {
    if (entry.self) return wording.self(entry.label);
    return entry.kind === 'chat' ? wording.chat(entry.label) : entry.label;
  });
  return wording.question([...choices, wording.everyone].join(wording.separator));
}

export function withRecipientQuestion(
  assessment: FlowAssessment,
  words: string,
  dir: RecipientDirectory,
  wording: RecipientWording,
): FlowAssessment {
  const question = recipientQuestion(assessment.skills, assessment.trigger, words, dir, wording);
  return question ? { ...assessment, questions: [...assessment.questions, question] } : assessment;
}

export function describeRecipientSetup(dir: RecipientDirectory): string[] {
  const described = PLATFORM_ORDER.filter((platform) => platform === 'telegram' || platform === 'line' || dir.connected[platform]);
  const lines = described.map((platform) => {
    const name = BOT_PLATFORM_NAMES[platform];
    if (!dir.connected[platform]) return `${name} bot: not connected.`;
    const own = pairedEntries(dir).filter((entry) => entry.platform === platform);
    const people = own.filter((entry) => entry.kind === 'person');
    const chats = own.length - people.length;
    const selfNote = people.some((entry) => entry.self) ? ' (one is the user)' : '';
    const chatNote = chats > 0 ? `, ${chats} group or channel chat(s)` : '';
    return `${name} bot: connected — ${people.length} paired ${people.length === 1 ? 'person' : 'people'}${selfNote}${chatNote}.`;
  });
  if (connectedPlatforms(dir).length === 0) {
    lines.push('The flow can still be built; the user connects a bot in Settings before it can send.');
  }
  return lines;
}
