import { clearBotPairingRequest, findBotContact, markBotPairingCardSent, recordBotPairingRequest } from '../botDirectory';
import { config } from '../config';
import { sendWebNotification } from '../helpers';
import { getLangCache, t } from '../i18n';
import type { BotApprovePairingResult, BotSetBlockedResult } from '../../shared/botPermissions';
import { BOT_PLATFORMS, BOT_PLATFORM_NAMES, isBotPlatform } from '../../shared/types';
import type { BotContact, BotPlatform } from '../../shared/types';
import { isBotUserBlocked, isBotUserPaired } from './rights';
import { setBotUserBlocked } from './mutate';
import { dailyAllowance } from './dailyAllowance';

export const PAIRING_REQUEST_RENEW_MS = 7 * 24 * 60 * 60 * 1_000;

export const PAIRING_REQUEST_DAILY_CARDS: Readonly<Record<BotPlatform, number>> = { telegram: 20, line: 5, discord: 20, slack: 20, lineSelf: 20 } as const;

export interface BotPairingProfile {
  userId: string;
  username?: string;
  firstName?: string;
  lastName?: string;
}

export type BotPairingOutcome = 'paired' | 'alreadyPaired' | 'failed';

export type BotPairer = (profile: BotPairingProfile) => BotPairingOutcome | Promise<BotPairingOutcome>;

const pairers = new Map<BotPlatform, BotPairer>();
const cards = Object.fromEntries(
  BOT_PLATFORMS.map((platform) => [platform, dailyAllowance(PAIRING_REQUEST_DAILY_CARDS[platform])]),
) as Record<BotPlatform, ReturnType<typeof dailyAllowance>>;
let queue: Promise<unknown> = Promise.resolve();

export function registerBotPairer(platform: BotPlatform, pairer: BotPairer | null): void {
  if (pairer) pairers.set(platform, pairer);
  else pairers.delete(platform);
}

export function isPairingRequestWaiting(contact: Pick<BotContact, 'pairingRequestedAt'> | undefined, state: { paired: boolean; blocked: boolean }): boolean {
  return Boolean(contact?.pairingRequestedAt) && !state.paired && !state.blocked;
}

function displayName(profile: BotPairingProfile): string {
  const full = [profile.firstName, profile.lastName].filter(Boolean).join(' ').trim();
  if (full) return full;
  return profile.username ? `@${profile.username}` : `ID ${profile.userId}`;
}

function notifyDesktop(platform: BotPlatform, profile: BotPairingProfile, group?: { title: string }): void {
  if (!config.notifyEvents.botRequests) return;
  const strings = getLangCache();
  const vars = { platform: BOT_PLATFORM_NAMES[platform], name: displayName(profile) };
  sendWebNotification(
    t(strings, 'bot.pairingRequest.notify.title'),
    group
      ? t(strings, 'bot.pairingRequest.notify.groupBody', { ...vars, group: group.title })
      : t(strings, 'bot.pairingRequest.notify.body', vars),
    'info',
    { id: 'open-bot-settings', label: t(strings, 'bot.group.notify.action') },
  );
}

function serial<T>(work: () => Promise<T>): Promise<T> {
  const run = queue.then(work, work);
  queue = run.catch(() => undefined);
  return run;
}

export function noteBotPairingRequest(
  platform: BotPlatform,
  profile: BotPairingProfile,
  now: Date = new Date(),
  group?: { title: string },
): Promise<boolean> {
  return serial(async () => {
    const id = String(profile.userId ?? '').trim();
    if (!id || isBotUserBlocked(platform, id) || isBotUserPaired(platform, id)) return false;
    const existing = await findBotContact(platform, 'user', id);
    const since = Date.parse(existing?.pairingRequestedAt ?? '');
    const waiting = Number.isFinite(since) && now.getTime() - since < PAIRING_REQUEST_RENEW_MS;
    if (waiting && existing?.pairingCardAt) return false;
    if (!waiting) {
      await recordBotPairingRequest({
        platform,
        id,
        ...(profile.username ? { username: profile.username } : {}),
        ...(profile.firstName ? { firstName: profile.firstName } : {}),
        ...(profile.lastName ? { lastName: profile.lastName } : {}),
      }, now.toISOString());
    }
    if (!cards[platform].take(now)) return false;
    await markBotPairingCardSent(platform, id, now.toISOString());
    notifyDesktop(platform, { ...profile, userId: id }, group);
    return true;
  });
}

export async function waitingBotPairingRequest(platform: BotPlatform, userId: string): Promise<BotContact | null> {
  const id = String(userId ?? '').trim();
  if (!id) return null;
  const contact = await findBotContact(platform, 'user', id);
  const waiting = isPairingRequestWaiting(contact, { paired: isBotUserPaired(platform, id), blocked: isBotUserBlocked(platform, id) });
  return waiting && contact ? contact : null;
}

const USER_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

function readRequest(request: unknown): { platform: BotPlatform; userId: string } | null {
  const body = (request && typeof request === 'object') ? request as Record<string, unknown> : {};
  const { platform } = body;
  if (typeof platform !== 'string' || !isBotPlatform(platform)) return null;
  const raw = typeof body.userId === 'number' && Number.isSafeInteger(body.userId) ? String(body.userId) : body.userId;
  const userId = typeof raw === 'string' ? raw.trim() : '';
  if (!USER_ID_PATTERN.test(userId)) return null;
  if (platform === 'telegram' && !/^\d{1,20}$/.test(userId)) return null;
  return { platform, userId };
}

export async function approveBotPairingRequest(request: unknown, options: { anyoneOnFile?: boolean } = {}): Promise<BotApprovePairingResult> {
  const target = readRequest(request);
  if (!target) return { ok: false, reason: 'invalidRequest' };
  const { platform, userId } = target;
  if (isBotUserPaired(platform, userId)) return { ok: true, newlyPaired: false };
  if (isBotUserBlocked(platform, userId)) return { ok: false, reason: 'blocked' };
  const contact = await waitingBotPairingRequest(platform, userId)
    ?? (options.anyoneOnFile ? await findBotContact(platform, 'user', userId) ?? null : null);
  if (!contact) return { ok: false, reason: 'noRequest' };
  const pairer = pairers.get(platform);
  if (!pairer) return { ok: false, reason: 'unavailable' };
  let outcome: BotPairingOutcome;
  try {
    outcome = await pairer({
      userId,
      ...(contact.username ? { username: contact.username } : {}),
      ...(contact.firstName ? { firstName: contact.firstName } : {}),
      ...(contact.lastName ? { lastName: contact.lastName } : {}),
    });
  } catch {
    outcome = 'failed';
  }
  if (outcome === 'failed') return { ok: false, reason: 'unavailable' };
  await clearBotPairingRequest(platform, userId);
  return { ok: true, newlyPaired: outcome === 'paired' };
}

export async function setBotUserBlockedAnsweringRequest(request: unknown): Promise<BotSetBlockedResult> {
  const result = setBotUserBlocked(request);
  if (!result.ok || !result.blocked) return result;
  const { platform, userId } = request as { platform: BotPlatform; userId: unknown };
  await clearBotPairingRequest(platform, String(userId).trim()).catch(() => undefined);
  return result;
}

export function __resetPairingRequests(): void {
  pairers.clear();
  for (const platform of BOT_PLATFORMS) cards[platform].reset();
  queue = Promise.resolve();
}
