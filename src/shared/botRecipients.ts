import type {
  AgentFlowRecipient, BotPlatform, FlowDefinition, LinePairedUser, TelegramChannel, TelegramPairedUser, TriggerType,
} from './types';
import { BOT_PLATFORMS, parseBotPlatform } from './types';
import { escapeRegExp } from './regex';

export interface RecipientEntry {
  platform: BotPlatform;
  id: string;
  label: string;
  keys: string[];
  kind: 'person' | 'chat';
  self: boolean;
  live?: true;
}

export const LINE_SELF_MAX_RECIPIENTS = 20;

export interface RecipientDirectory {
  connected: Record<BotPlatform, boolean>;
  entries: RecipientEntry[];
}

function noneConnected(): Record<BotPlatform, boolean> {
  return Object.fromEntries(BOT_PLATFORMS.map((platform) => [platform, false])) as Record<BotPlatform, boolean>;
}

export const EMPTY_RECIPIENT_DIRECTORY: RecipientDirectory = {
  connected: noneConnected(),
  entries: [],
};

interface PairedPeopleSource {
  connected: boolean;
  pairedUsers: readonly LinePairedUser[];
}

type StringIdPlatform = Exclude<BotPlatform, 'telegram'>;
const STRING_ID_PLATFORMS: readonly StringIdPlatform[] = ['line', 'discord', 'slack', 'lineSelf'];

export interface RecipientSources extends Partial<Record<Exclude<StringIdPlatform, 'line' | 'lineSelf'>, PairedPeopleSource>> {
  telegram: { connected: boolean; pairedUsers: readonly TelegramPairedUser[]; channels: readonly TelegramChannel[] };
  line: PairedPeopleSource;
  lineSelf?: PairedPeopleSource & { chats?: readonly { id: string; label: string }[] };
  self: Partial<Record<BotPlatform, readonly string[]>>;
}

export const PLATFORM_ORDER: readonly BotPlatform[] = BOT_PLATFORMS;

export function normalizeRecipientName(value: string): string {
  return value.normalize('NFKC').toLowerCase().trim().replace(/^@+/, '').replace(/\s+/g, ' ').trim();
}

function keysOf(...names: Array<string | undefined>): string[] {
  return [...new Set(names.map((name) => normalizeRecipientName(name ?? '')).filter(Boolean))];
}

export function buildRecipientDirectory(src: RecipientSources): RecipientDirectory {
  const entries: RecipientEntry[] = [];
  if (src.telegram.connected) {
    for (const user of src.telegram.pairedUsers) {
      const id = String(user.userId);
      const fullName = [user.firstName, user.lastName].filter(Boolean).join(' ');
      const label = fullName || (user.username ? `@${user.username}` : id);
      entries.push({
        platform: 'telegram', id, label, kind: 'person',
        keys: keysOf(fullName, user.firstName, user.username),
        self: (src.self.telegram ?? []).includes(id),
      });
    }
    for (const channel of src.telegram.channels) {
      if (!channel.canPost) continue;
      const id = String(channel.chatId);
      entries.push({
        platform: 'telegram', id, label: channel.title || (channel.username ? `@${channel.username}` : id), kind: 'chat',
        keys: keysOf(channel.title, channel.username),
        self: false,
      });
    }
  }
  const connected = { ...noneConnected(), telegram: src.telegram.connected };
  for (const platform of STRING_ID_PLATFORMS) {
    const source = src[platform];
    if (!source?.connected) continue;
    connected[platform] = true;
    for (const user of source.pairedUsers) {
      entries.push({
        platform, id: user.userId, label: user.displayName || user.userId, kind: 'person',
        keys: keysOf(user.displayName),
        self: (src.self[platform] ?? []).includes(user.userId),
      });
    }
  }
  if (src.lineSelf?.connected) {
    const paired = new Set(entries.filter((entry) => entry.platform === 'lineSelf').map((entry) => entry.id));
    for (const chat of src.lineSelf.chats ?? []) {
      if (paired.has(chat.id)) continue;
      entries.push({ platform: 'lineSelf', id: chat.id, label: chat.label, kind: 'chat', keys: keysOf(chat.label), self: false, live: true });
    }
  }
  return { connected, entries };
}

export function pairedEntries(dir: RecipientDirectory): RecipientEntry[] {
  return dir.entries.filter((entry) => !entry.live);
}

export function directorySeenBy(dir: RecipientDirectory, platform: BotPlatform, id: string): RecipientDirectory {
  return {
    ...dir,
    entries: dir.entries.map((entry) => ({ ...entry, self: entry.kind === 'person' && entry.platform === platform && entry.id === id })),
  };
}

export function botStepTargets(config: Record<string, string>): string {
  return (config.chatIds ?? '').trim() || (config.chatId ?? '').trim();
}

export function splitTargets(raw: string): string[] {
  return raw.split(/[,，、]/).map((part) => part.trim()).filter(Boolean);
}

const TEMPLATE_RE = /\{\{[^}]+\}\}/;
const TELEGRAM_ID_RE = /^-?\d+$/;
const LINE_ID_RE = /^[UCR][0-9a-f]{32}$/i;
const DISCORD_ID_RE = /^\d{17,20}$/;
const SLACK_ID_RE = /^[UWCGD][A-Z0-9]{8,12}$/;
const LINE_PC_ID_RE = /^(?:u[0-9a-f]{32}\/)?[uc][0-9a-f]{32}$/;

const RECIPIENT_ID_PATTERNS: Readonly<Record<StringIdPlatform, RegExp>> = {
  line: LINE_ID_RE,
  discord: DISCORD_ID_RE,
  slack: SLACK_ID_RE,
  lineSelf: LINE_PC_ID_RE,
};
const SELF_TOKENS = new Set(['me', 'myself', 'self', '我', '我自己', '自己', '本人', '我本人']);
const ALL_TOKENS = new Set(['all', 'everyone', '*', '所有人', '全部', '大家']);

export function namesSelf(token: string): boolean {
  return SELF_TOKENS.has(normalizeRecipientName(token));
}

export function namesEveryone(token: string): boolean {
  return ALL_TOKENS.has(normalizeRecipientName(token));
}

export function isRecipientId(token: string, platform: BotPlatform): boolean {
  const value = token.trim();
  if (platform === 'telegram') return TELEGRAM_ID_RE.test(value) && Number(value) !== 0;
  return RECIPIENT_ID_PATTERNS[platform].test(value);
}

export type RecipientMatch =
  | { kind: 'keep' }
  | { kind: 'all' }
  | { kind: 'entry'; entry: RecipientEntry }
  | { kind: 'unknown' }
  | { kind: 'ambiguous'; candidates: RecipientEntry[] };

function pickOne(candidates: readonly RecipientEntry[]): RecipientMatch {
  if (candidates.length === 0) return { kind: 'unknown' };
  if (candidates.length === 1) return { kind: 'entry', entry: candidates[0]! };
  return { kind: 'ambiguous', candidates: [...candidates] };
}

function selfCandidates(pool: readonly RecipientEntry[]): RecipientEntry[] {
  const people = pool.filter((entry) => entry.kind === 'person');
  const marked = people.filter((entry) => entry.self);
  return marked.length > 0 ? marked : people;
}

export function matchRecipient(token: string, platform: BotPlatform, dir: RecipientDirectory): RecipientMatch {
  const raw = token.trim();
  if (TEMPLATE_RE.test(raw) || isRecipientId(raw, platform)) return { kind: 'keep' };
  const key = normalizeRecipientName(raw);
  if (!key) return { kind: 'unknown' };
  if (ALL_TOKENS.has(key)) return { kind: 'all' };
  const pool = dir.entries.filter((entry) => entry.platform === platform);
  if (SELF_TOKENS.has(key)) return pickOne(selfCandidates(pool));
  const exact = pool.filter((entry) => entry.keys.includes(key));
  if (exact.length > 0) return pickOne(exact);
  return pickOne(key.length >= 2 ? pool.filter((entry) => entry.keys.some((name) => name.includes(key))) : []);
}

export interface SendTargets {
  targets: string[];
  missing: string[];
  everyone: boolean;
}

export function resolveTargetsForSend(tokens: readonly string[], platform: BotPlatform, dir: RecipientDirectory): SendTargets {
  const targets: string[] = [];
  const missing: string[] = [];
  let everyone = false;
  for (const token of tokens) {
    const match = matchRecipient(token, platform, dir);
    if (match.kind === 'keep') targets.push(token);
    else if (match.kind === 'all') everyone = true;
    else if (match.kind === 'entry') targets.push(match.entry.id);
    else missing.push(token);
  }
  return { targets: everyone ? [] : [...new Set(targets)], missing, everyone };
}

const SELF_PHRASES: readonly RegExp[] = [
  /(?:給|给|傳給|传给|推給|推给|推到|發給|发给|寄給|寄给|送給|送给|通知|私訊|私信|提醒|告訴|告诉)我/,
  /我的\s*(?:手機|手机|電話|电话|帳號|账号|機器人|机器人|個人|个人|telegram|line|bot)/i,
  /個人(?!化)|个人(?!化)|我自己|本人/,
  /(?<![a-z])(?:me|myself)(?![a-z])|(?<![a-z])my (?:phone|telegram|line|account|bot|chat)(?![a-z])/i,
];
const EVERYONE_PHRASES = /所有人|每個人|每个人|大家|全部的人|所有已配對|所有已配对|廣播|广播|(?<![a-z])(?:everyone|everybody|broadcast)(?![a-z])|(?<![a-z])all (?:paired|users|of us)(?![a-z])/i;

export function saysForMe(words: string): boolean {
  return SELF_PHRASES.some((pattern) => pattern.test(words));
}

export function saysEveryone(words: string): boolean {
  return EVERYONE_PHRASES.test(words);
}

const ASCII_KEY_RE = /^[\x20-\x7e]+$/;

export function namedIn(words: string, entries: readonly RecipientEntry[]): RecipientEntry[] {
  const haystack = normalizeRecipientName(words);
  return entries.filter((entry) => entry.keys.some((key) => {
    if (key.length < 2) return false;
    if (!ASCII_KEY_RE.test(key)) return haystack.includes(key);
    return new RegExp(`(?<![a-z0-9])${escapeRegExp(key)}(?![a-z0-9])`).test(haystack);
  }));
}

export function connectedPlatforms(dir: RecipientDirectory): BotPlatform[] {
  return PLATFORM_ORDER.filter((platform) => dir.connected[platform]);
}

const BOT_COMMAND_TRIGGER: TriggerType = 'bot';

export interface RecipientIssue {
  index: number;
  kind: 'unknown' | 'ambiguous' | 'broadcast';
  token: string;
  count: number;
}

function platformChoice(config: Record<string, string>): BotPlatform | 'auto' {
  return parseBotPlatform(config.platform) ?? 'auto';
}

function withTargets(config: Record<string, string>, platform: BotPlatform | 'auto', ids: string): Record<string, string> {
  const { chatId: _legacy, ...rest } = config;
  return { ...rest, platform, chatIds: ids };
}

interface StepResult {
  config: Record<string, string>;
  issue?: Omit<RecipientIssue, 'index'>;
}

function defaultPlatform(dir: RecipientDirectory): BotPlatform {
  return connectedPlatforms(dir)[0] ?? 'telegram';
}

function resolveBlank(
  config: Record<string, string>,
  choice: BotPlatform | 'auto',
  dir: RecipientDirectory,
  words: string,
): StepResult {
  const platform: BotPlatform = choice !== 'auto' ? choice : defaultPlatform(dir);
  const people = dir.entries.filter((entry) => entry.platform === platform && entry.kind === 'person');
  const settled = choice === platform ? config : { ...config, platform };
  if (people.length <= 1 || saysEveryone(words)) return { config: settled };
  const self = people.filter((entry) => entry.self);
  if (saysForMe(words) && self.length === 1) return { config: withTargets(config, platform, self[0]!.id) };
  return { config: settled, issue: { kind: 'broadcast', token: '', count: people.length } };
}

function resolveStep(
  config: Record<string, string>,
  dir: RecipientDirectory,
  botTriggered: boolean,
  words: string,
): StepResult {
  if (TEMPLATE_RE.test(config.platform ?? '')) return { config };
  const choice = platformChoice(config);
  const tokens = splitTargets(botStepTargets(config));
  if (tokens.length === 0) return botTriggered ? { config } : resolveBlank(config, choice, dir, words);

  const platforms: BotPlatform[] = choice !== 'auto' ? [choice] : (connectedPlatforms(dir).length > 0 ? connectedPlatforms(dir) : ['telegram']);
  const attempts = platforms.map((platform) => {
    const matches = tokens.map((token) => ({ token, match: matchRecipient(token, platform, dir) }));
    const failed = matches.filter(({ match }) => match.kind === 'unknown' || match.kind === 'ambiguous');
    return { platform, matches, failed };
  });
  const best = attempts.reduce((winner, attempt) => (attempt.failed.length < winner.failed.length ? attempt : winner));

  const pinned = best.matches.some(({ token, match }) => match.kind === 'entry' || isRecipientId(token, best.platform));
  const platform: BotPlatform | 'auto' = choice !== 'auto' || pinned ? best.platform : botTriggered ? 'auto' : defaultPlatform(dir);
  const everyone = best.matches.some(({ match }) => match.kind === 'all');
  const ids = everyone ? '' : [...new Set(best.matches.map(({ token, match }) => (match.kind === 'entry' ? match.entry.id : token)))].join(',');
  const resolved = withTargets(config, platform, ids);
  const firstFailure = best.failed[0];
  if (!firstFailure) return { config: resolved };
  return { config: resolved, issue: { kind: firstFailure.match.kind as 'unknown' | 'ambiguous', token: firstFailure.token, count: 0 } };
}

const SENDER_TOKEN = '{{bot.triggerChatId}}';

export function flowRecipients(
  flow: FlowDefinition,
  dir: RecipientDirectory,
  only?: ReadonlySet<number>,
): AgentFlowRecipient[] {
  const out: AgentFlowRecipient[] = [];
  const seen = new Set<string>();
  const add = (recipient: AgentFlowRecipient): void => {
    const key = `${recipient.kind}:${recipient.name ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(recipient);
  };
  flow.steps.forEach((step, index) => {
    if (step.type !== 'bot' || (only && !only.has(index))) return;
    const tokens = splitTargets(botStepTargets(step.config));
    if (tokens.length === 0) add({ kind: 'everyone' });
    for (const token of tokens) {
      if (token.replace(/\s+/g, '') === SENDER_TOKEN) add({ kind: 'sender' });
      else add({ kind: 'name', name: dir.entries.find((entry) => entry.id === token)?.label ?? token });
    }
  });
  return out;
}

export interface ResolveRecipientsOptions {
  words: string;
  only?: ReadonlySet<number>;
}

export function resolveFlowRecipients(
  flow: FlowDefinition,
  dir: RecipientDirectory,
  options: ResolveRecipientsOptions,
): { flow: FlowDefinition; issues: RecipientIssue[] } {
  const botTriggered = [flow.trigger, ...(flow.extraTriggers ?? [])].some((trigger) => trigger.type === BOT_COMMAND_TRIGGER);
  const issues: RecipientIssue[] = [];
  const steps = flow.steps.map((step, index) => {
    if (step.type !== 'bot' || (options.only && !options.only.has(index))) return step;
    const result = resolveStep(step.config, dir, botTriggered, options.words);
    if (result.issue) issues.push({ index, ...result.issue });
    return result.config === step.config ? step : { ...step, config: result.config };
  });
  return { flow: { ...flow, steps }, issues };
}
