import { randomBytes } from 'node:crypto';
import type { FlowButton } from '../../shared/types';
import { builtinFlowRight } from '../../shared/builtinFlowRight';
import { telegramCallbackData } from './callbackRouter';

/** Prefix of a flow button's `callback_data`; the export buttons use their own. */
export const FLOW_BUTTON_CB_PREFIX = 'fb';

const BUTTON_TTL_MS = 10 * 60_000;
/** An analysis button is there for the whole chat, and a chat reads a post hours after it came. */
const SHARED_BUTTON_TTL_MS = 24 * 60 * 60_000;
const MAX_LIVE_BUTTONS = 2_000;

export interface FlowButtonRecord {
  flowId: string;
  input: string;
  chatId: number;
  /** The person who started the run; only they may press, unless `shared`. Absent for a run nobody started. */
  userId?: number;
  /** An analysis button: anyone in the chat may press it, and is checked as themselves. */
  shared?: boolean;
  expiresAt: number;
  /** Its run is still going: a second tap now would start the same download twice. */
  busy?: boolean;
}

const live = new Map<string, FlowButtonRecord>();

function prune(now: number): void {
  for (const [token, record] of live) {
    if (record.expiresAt <= now) live.delete(token);
  }
  // Oldest first (Map keeps insertion order) once a flood of menus outgrows the cap.
  while (live.size > MAX_LIVE_BUTTONS) {
    const oldest = live.keys().next().value;
    if (oldest === undefined) break;
    live.delete(oldest);
  }
}

/**
 * A token standing in for one button. The callback data carries only this — Telegram caps it at
 * 64 bytes and anything in it comes back from the client untouched by us, so a flow id or an
 * input there would be a request anyone could forge.
 */
export function registerFlowButton(
  button: FlowButton,
  owner: { flowId: string; chatId: number; userId?: number },
  now = Date.now(),
): string {
  prune(now);
  const token = randomBytes(12).toString('base64url');
  const shared = isAnalysisButton(owner.flowId, button.input);
  live.set(token, {
    flowId: owner.flowId, input: button.input, chatId: owner.chatId, userId: owner.userId,
    expiresAt: now + (shared ? SHARED_BUTTON_TTL_MS : BUTTON_TTL_MS),
    ...(shared ? { shared } : {}),
  });
  return token;
}

/**
 * A built-in's button that only reads and sums up — "analyze" under a forwarded post or page, the
 * video menu's summary — and so belongs to the chat rather than to whoever pasted the link. A
 * download's button, and every button of a person's own flow, stays with the one who started it.
 */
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

/**
 * Takes the button for this press. It keeps working until it expires — the person may press it
 * again after deleting the video it sent — but not while its own run is still going, so the second
 * tap of a double tap does not start the same download twice. `releaseFlowButton` frees it when
 * the run ends. A press by someone else leaves it in place for the person it belongs to; an
 * analysis button (`shared`) is anyone's in the chat, one run at a time.
 */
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

/**
 * Widest label (CJK counts 2) that still shares a row: a quality, size and destination label fits.
 * A phone that cannot fit two cuts the tail, and the quality and size come first.
 */
const PAIR_MAX_WIDTH = 32;

/** Hangul, CJK, fullwidth forms: two columns each. */
const WIDE_CHAR = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/u;

function labelWidth(label: string): number {
  let width = 0;
  for (const ch of label) width += WIDE_CHAR.test(ch) ? 2 : 1;
  return width;
}

/**
 * A group's row on a phone: at most this many buttons (Telegram takes 8) and this much label
 * width, so `360p … 2160p60` share one row and a seventh button splits the group in two.
 */
const ROW_MAX_BUTTONS = 6;
const ROW_MAX_WIDTH = 36;

/**
 * In order. Buttons in groups (`rowStart`, the video menu's actions and qualities) get rows of
 * their own per group, as few as fit, split evenly. Otherwise two to a row: a label too wide to
 * share gets a row of its own; in a run of narrow ones with an odd count, the first stands alone —
 * it is the menu's lead choice ("summary").
 */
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

/**
 * The inline keyboard for a message, each button behind a fresh token; a button with an address
 * (`FlowButton.url`) opens it instead and runs nothing.
 */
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
