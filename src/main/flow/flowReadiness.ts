import { SOCKET_BOT_PLATFORMS } from '../../shared/types';
import type { FlowBuildBlocker, FlowSetupNeed, SkillType } from '../../shared/types';
import { SKILL_TYPES } from '../../shared/flowSkillSpecs';
import { config } from '../config';
import { isSocketBotConfigured } from './botRecipientDirectory';
import { getYtdlToolsState } from '../youtubeDownload';
import { calendarCount } from '../calendar/calendarStore';
import { readableMailAccounts, usableMailAccounts } from '../mail/mailAccount';
import { pcInUse } from '../../shared/lineAccountsConfig';
import { linePcFound } from '../line/locator';
import { lineUnavailableHere } from '../line/linePlatform';

export interface IntegrationSnapshot {
  telegram: boolean;
  line: boolean;
  socketBots?: boolean;
  botRecipients: number;
  smtp: boolean;
  lineReader: boolean;
  ytdlTools?: boolean;
  calendars?: number;
  mailbox?: boolean;
  linePc?: boolean;
  lineUnavailable?: boolean;
}

const NEED_BY_SKILL: Partial<Record<SkillType, FlowSetupNeed>> = {
  bot: 'bot',
  email_send: 'email',
  line_read: 'line',
  line_send: 'line',
  telegram_read: 'telegram',
  youtube_download: 'ytdl',
  calendar: 'calendar',
  mail_fetch: 'mailbox',
};

export function setupNeedFor(skill: SkillType): FlowSetupNeed | null {
  return NEED_BY_SKILL[skill] ?? null;
}

function mailSource() {
  return { mailAccounts: config.mailAccounts ?? [], mailDefaultId: config.mailDefaultId ?? '' };
}

export function snapshotIntegrations(): IntegrationSnapshot {
  const telegram = Boolean(config.telegram?.enabled && config.telegram.botToken);
  const line = Boolean(config.line?.enabled && config.line.channelAccessToken);
  const telegramPaired = config.telegram?.pairing?.pairedUsers?.length ?? 0;
  const linePaired = config.line?.pairing?.pairedUsers?.length ?? 0;
  const socket = SOCKET_BOT_PLATFORMS.filter((platform) => isSocketBotConfigured(platform));
  const socketPaired = socket.reduce((sum, platform) => sum + (config[platform]?.pairing?.pairedUsers?.length ?? 0), 0);
  return {
    telegram,
    line,
    socketBots: socket.length > 0,
    botRecipients: (telegram ? telegramPaired : 0) + (line ? linePaired : 0) + socketPaired,
    smtp: usableMailAccounts(mailSource()).length > 0,
    lineReader: Boolean(config.lineReaderEnabled),
    ytdlTools: ['ready', 'custom'].includes(getYtdlToolsState().status),
    calendars: calendarCount(),
    mailbox: readableMailAccounts(mailSource()).length > 0,
  };
}

export async function linePcUsable(): Promise<boolean> {
  return pcInUse(config.lineAccounts) && await linePcFound();
}

export async function lineIntegrations(): Promise<Pick<IntegrationSnapshot, 'linePc' | 'lineUnavailable'>> {
  if (await lineUnavailableHere()) return { linePc: false, lineUnavailable: true };
  return { linePc: await linePcUsable(), lineUnavailable: false };
}

export function isSetupDone(need: FlowSetupNeed, snap: IntegrationSnapshot): boolean {
  if (need === 'bot') return (snap.telegram || snap.line || snap.socketBots === true) && snap.botRecipients > 0;
  if (need === 'email') return snap.smtp;
  if (need === 'ytdl') return snap.ytdlTools === true;
  if (need === 'calendar') return (snap.calendars ?? 0) > 0;
  if (need === 'mailbox') return snap.mailbox === true;
  if (need === 'telegram') return snap.telegram;
  return snap.lineReader;
}

export interface ReadinessProbe {
  ready: SkillType[];
  blocked: FlowBuildBlocker[];
}

export function probeReadiness(
  skills: readonly SkillType[],
  snap: IntegrationSnapshot,
): ReadinessProbe {
  const ready: SkillType[] = [];
  const blocked: FlowBuildBlocker[] = [];
  for (const skill of skills) {
    const need = setupNeedFor(skill);
    if (need && !isSetupDone(need, snap)) blocked.push({ skill, need });
    else ready.push(skill);
  }
  return { ready, blocked };
}

const KNOWN_SKILLS = new Set<string>(SKILL_TYPES);

export function setupBlockersFor(
  skills: unknown,
  snap: IntegrationSnapshot = snapshotIntegrations(),
): FlowBuildBlocker[] {
  if (!Array.isArray(skills)) return [];
  const known = skills.filter((skill): skill is SkillType => typeof skill === 'string' && KNOWN_SKILLS.has(skill));
  return probeReadiness([...new Set(known)], snap).blocked;
}
