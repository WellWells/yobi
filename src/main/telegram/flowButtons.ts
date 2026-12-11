import { randomBytes } from 'node:crypto';
import type { FlowButton } from '../../shared/types';
import { builtinFlowRight } from '../../shared/builtinFlowRight';
import { PLACE_FLOW_ID } from '../../shared/placeLine';
import { telegramCallbackData } from './callbackRouter';

export const FLOW_BUTTON_CB_PREFIX = 'fb';

const BUTTON_TTL_MS = 10 * 60_000;
const SHARED_BUTTON_TTL_MS = 24 * 60 * 60_000;
const MAX_LIVE_BUTTONS = 2_000;

export interface FlowButtonRecord {
  flowId: string;
  input: string;
  chatId: number;
  userId?: number;
  shared?: boolean;
  expiresAt: number;
  busy?: boolean;
}

const live = new Map<string, FlowButtonRecord>();

function prune(now: number): void {
  for (const [token, record] of live) {
    if (record.expiresAt <= now) live.delete(token);
  }
  while (live.size > MAX_LIVE_BUTTONS) {
    const oldest = live.keys().next().value;
    if (oldest === undefined) break;
    live.delete(oldest);
  }
}

export function registerFlowButton(
  button: FlowButton,
  owner: { flowId: string; chatId: number; userId?: number },
  now = Date.now(),
): string {
  prune(now);
  const token = randomBytes(12).toString('base64url');
  const shared = owner.flowId === PLACE_FLOW_ID || isAnalysisButton(owner.flowId, button.input);
  live.set(token, {
    flowId: owner.flowId, input: button.input, chatId: owner.chatId, userId: owner.userId,
    expiresAt: now + (shared ? SHARED_BUTTON_TTL_MS : BUTTON_TTL_MS),
    ...(shared ? { shared } : {}),
  });
  return token;
}

export function isAnalysisButton(flowId: string, input: string): boolean {
  return builtinFlowRight(flowId, input) === 'analyze';
}

export function flowButtonCallbackData(token: string): string {
  return telegramCallbackData(FLOW_BUTTON_CB_PREFIX, token);
}

export function parseFlowButtonCallback(data: string | undefined): string | null {
  if (!data?.startsWith(`${FLOW_BUTTON_CB_PREFIX}:`)) return null;
  const token = data.slice(FLOW_BUTTON_CB_PREFIX.length + 1);
  return /^[\w-]{16}$/.test(token) ? token : null;
}

export type FlowButtonClaim =
  | { ok: true; record: FlowButtonRecord }
  | { ok: false; reason: 'expired' | 'otherChat' | 'otherUser' | 'busy' };

export function claimFlowButton(token: string, press: { chatId: number; userId: number }, now = Date.now()): FlowButtonClaim {
  prune(now);
  const record = live.get(token);
  if (!record) return { ok: false, reason: 'expired' };
  if (record.chatId !== press.chatId) return { ok: false, reason: 'otherChat' };
  if (!record.shared && record.userId !== undefined && record.userId !== press.userId) return { ok: false, reason: 'otherUser' };
  if (record.busy) return { ok: false, reason: 'busy' };
  record.busy = true;
  return { ok: true, record };
}

export function releaseFlowButton(token: string): void {
  const record = live.get(token);
  if (record) record.busy = false;
}

export function clearFlowButtons(): void {
  live.clear();
}

const PAIR_MAX_WIDTH = 32;

const WIDE_CHAR = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/u;

function labelWidth(label: string): number {
  let width = 0;
  for (const ch of label) width += WIDE_CHAR.test(ch) ? 2 : 1;
  return width;
}

const ROW_MAX_BUTTONS = 6;
const ROW_MAX_WIDTH = 36;

export function flowButtonRows<T extends { label: string; rowStart?: boolean }>(buttons: readonly T[]): T[][] {
  if (!buttons.some((button) => button.rowStart)) return pairedRows(buttons);
  const groups: T[][] = [];
  for (const button of buttons) {
    if (button.rowStart || groups.length === 0) groups.push([]);
    groups[groups.length - 1].push(button);
  }
  return groups.flatMap(groupRows);
}

function groupRows<T extends { label: string }>(group: readonly T[]): T[][] {
  const width = group.reduce((sum, button) => sum + labelWidth(button.label), 0);
  const count = Math.max(1, Math.ceil(group.length / ROW_MAX_BUTTONS), Math.ceil(width / ROW_MAX_WIDTH));
  const size = Math.ceil(group.length / count);
  const rows: T[][] = [];
  for (let i = 0; i < group.length; i += size) rows.push(group.slice(i, i + size));
  return rows;
}

function pairedRows<T extends { label: string }>(buttons: readonly T[]): T[][] {
  const rows: T[][] = [];
  let run: T[] = [];
  const closeRun = (): void => {
    if (run.length % 2 === 1) rows.push([run.shift() as T]);
    for (let i = 0; i < run.length; i += 2) rows.push(run.slice(i, i + 2));
    run = [];
  };
  for (const button of buttons) {
    if (labelWidth(button.label) > PAIR_MAX_WIDTH) {
      closeRun();
      rows.push([button]);
    } else {
      run.push(button);
    }
  }
  closeRun();
  return rows;
}

export function flowButtonKeyboard(
  buttons: readonly FlowButton[],
  owner: { flowId: string; chatId: number; userId?: number },
): { inline_keyboard: Array<Array<{ text: string; callback_data: string } | { text: string; url: string }>> } {
  return {
    inline_keyboard: flowButtonRows(buttons).map((row) => row.map((button) => (button.url
      ? { text: button.label, url: button.url }
      : { text: button.label, callback_data: flowButtonCallbackData(registerFlowButton(button, owner)) }))),
  };
}
