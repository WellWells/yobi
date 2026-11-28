import type { TriggerConfig } from './types';
import { BOT_COMMAND_RE, SYSTEM_EVENTS } from './types';
import type { SystemEvent } from './types';
import { parseCronToScheduleFields } from './flowSchedule';
import { isUsableWatchFolder, parseWatchPatterns } from './flowFileTrigger';
import { oneTimeTriggerFromRunAt } from './flowRunAt';
import { MAX_MESSAGE_CHATS, isMessageSourcePlatform, messageKeywords, messageTriggerChats } from './flowMessageTrigger';

export type TriggerValidationResult =
  | { ok: true; trigger: TriggerConfig }
  | { ok: false; error: string };

const ACCEL_MODIFIER_RE = /^(commandorcontrol|cmdorctrl|command|cmd|control|ctrl|alt|option|altgr|shift|super|meta)$/i;
const ACCEL_BARE_KEY_RE = /^(f([1-9]|1[0-9]|2[0-4])|volumeup|volumedown|volumemute|mediaplaypause|medianexttrack|mediaprevioustrack|mediastop)$/i;
const ACCEL_KEY_RE = /^([0-9a-z]|f([1-9]|1[0-9]|2[0-4])|plus|space|tab|capslock|numlock|scrolllock|backspace|delete|insert|return|enter|up|down|left|right|home|end|pageup|pagedown|escape|esc|printscreen|volumeup|volumedown|volumemute|mediaplaypause|medianexttrack|mediaprevioustrack|mediastop|num[0-9]|numdec|numadd|numsub|nummult|numdiv|[`~!@#$%^&*()\-_=[\]{};:'",.<>/?\\|])$/i;

function isValidAccelerator(keys: string): boolean {
  const parts = keys.split('+').map((p) => p.trim());
  if (parts.some((p) => !p)) return false;
  const key = parts[parts.length - 1];
  const modifiers = parts.slice(0, -1);
  if (!ACCEL_KEY_RE.test(key)) return false;
  if (!modifiers.every((m) => ACCEL_MODIFIER_RE.test(m))) return false;
  return modifiers.length > 0 || ACCEL_BARE_KEY_RE.test(key);
}

function isPlausibleCronExpression(expression: string): boolean {
  const parts = expression.split(/\s+/);
  if (parts.length !== 5 && parts.length !== 6) return false;
  const [minute, hour, dayOfMonth, month, dayOfWeek] = parts.slice(parts.length - 5);
  const numeric = /^[\d*,/-]+$/;
  const named = /^[\da-z*,/-]+$/i;
  return (parts.length === 5 || numeric.test(parts[0]))
    && numeric.test(minute) && numeric.test(hour) && numeric.test(dayOfMonth)
    && named.test(month) && named.test(dayOfWeek);
}

/** The folder is required and must stand on its own; a blank pattern means any file. */
function validateFileTrigger(tr: Record<string, unknown>): TriggerValidationResult {
  const watchFolder = typeof tr.watchFolder === 'string' ? tr.watchFolder.trim() : '';
  if (!watchFolder) return { ok: false, error: 'File trigger is missing "watchFolder"' };
  if (!isUsableWatchFolder(watchFolder)) {
    return { ok: false, error: `Invalid watchFolder "${watchFolder}" — use a full folder path such as "C:\\Users\\me\\Downloads", or one under the home folder such as "~/Downloads"` };
  }
  const watchPattern = parseWatchPatterns(typeof tr.watchPattern === 'string' ? tr.watchPattern : '').join('; ');
  const watchSubfolders = tr.watchSubfolders === true || tr.watchSubfolders === 'true';
  return {
    ok: true,
    trigger: {
      type: 'file',
      watchFolder,
      ...(watchPattern ? { watchPattern } : {}),
      ...(watchSubfolders ? { watchSubfolders } : {}),
    },
  };
}

/**
 * The app and at least one chat are required; chats come as a list or, written by hand, as one
 * line separated by commas or new lines. A blank keyword means every message.
 */
function validateMessageTrigger(tr: Record<string, unknown>): TriggerValidationResult {
  const platform = typeof tr.messagePlatform === 'string' ? tr.messagePlatform.trim() : '';
  if (!isMessageSourcePlatform(platform)) {
    return { ok: false, error: 'Message trigger needs "messagePlatform": "lineSelf" (LINE on this computer) or "telegram" (a Telegram group the bot is in)' };
  }
  const rawChats = Array.isArray(tr.messageChats)
    ? tr.messageChats.filter((chat): chat is string => typeof chat === 'string')
    : typeof tr.messageChats === 'string' ? tr.messageChats.split(/[\n,，、]+/) : [];
  const messageChats = messageTriggerChats({ messageChats: rawChats });
  if (messageChats.length === 0) {
    return { ok: false, error: 'Message trigger is missing "messageChats" — list the chats to listen to, by name' };
  }
  if (messageChats.length > MAX_MESSAGE_CHATS) {
    return { ok: false, error: `Message trigger lists ${messageChats.length} chats — at most ${MAX_MESSAGE_CHATS}` };
  }
  const messageKeyword = messageKeywords(typeof tr.messageKeyword === 'string' ? tr.messageKeyword : '').join(', ');
  return {
    ok: true,
    trigger: { type: 'message', messagePlatform: platform, messageChats, ...(messageKeyword ? { messageKeyword } : {}) },
  };
}

export function validateTrigger(raw: unknown): TriggerValidationResult {
  const manual: TriggerValidationResult = { ok: true, trigger: { type: 'manual' } };
  if (typeof raw !== 'object' || raw === null) return manual;
  const tr = raw as Record<string, unknown>;
  if (tr.type === undefined || tr.type === 'manual') return manual;

  if (tr.type === 'hotkey') {
    const keys = typeof tr.keys === 'string' ? tr.keys.trim() : '';
    if (!keys) return { ok: false, error: 'Hotkey trigger is missing "keys"' };
    if (!isValidAccelerator(keys)) {
      return { ok: false, error: `Invalid hotkey "${keys}" — use a keyboard accelerator like "CommandOrControl+Shift+Y" (modifiers joined with "+", one key at the end) or a bare media/volume/function key` };
    }
    return { ok: true, trigger: { type: 'hotkey', keys } };
  }
  if (tr.type === 'cron') {
    // The flow compiler's one-time schedule; never stored, so a saved flow never comes back through here with it.
    if (typeof tr.runAt === 'string' && tr.runAt.trim()) return oneTimeTriggerFromRunAt(tr.runAt);
    const cronExpression = typeof tr.cronExpression === 'string' ? tr.cronExpression.trim() : '';
    if (!cronExpression) return { ok: false, error: 'Cron trigger is missing "cronExpression"' };
    if (!isPlausibleCronExpression(cronExpression)) {
      return { ok: false, error: `Invalid cronExpression "${cronExpression}" — use standard 5-field cron (minute hour day-of-month month day-of-week), e.g. "0 8 * * 1-5", or 6 fields with leading seconds` };
    }
    const scheduleFields = parseCronToScheduleFields(cronExpression);
    return { ok: true, trigger: scheduleFields ? { type: 'cron', cronExpression, ...scheduleFields } : { type: 'cron', cronExpression } };
  }
  if (tr.type === 'bot' || tr.type === 'chat') {
    const commandKey = tr.type === 'bot' ? 'botCommand' : 'chatCommand';
    const command = typeof tr[commandKey] === 'string' ? (tr[commandKey] as string).trim().replace(/^\//, '').toLowerCase() : '';
    if (!command) return { ok: false, error: `${tr.type === 'bot' ? 'Bot' : 'Chat'} trigger is missing "${commandKey}"` };
    if (!BOT_COMMAND_RE.test(command)) {
      return { ok: false, error: `Invalid ${commandKey} "${command}" — commands must start with a lowercase letter and use only a-z, 0-9 and _ (max 32 chars)` };
    }
    if (tr.type === 'bot') {
      return {
        ok: true,
        trigger: {
          type: 'bot',
          botCommand: command,
          botCommandDescription: typeof tr.botCommandDescription === 'string' ? tr.botCommandDescription : '',
          botInputVariable: typeof tr.botInputVariable === 'string' && tr.botInputVariable.trim() ? tr.botInputVariable.trim() : 'input',
        },
      };
    }
    return {
      ok: true,
      trigger: {
        type: 'chat',
        chatCommand: command,
        chatCommandDescription: typeof tr.chatCommandDescription === 'string' ? tr.chatCommandDescription : '',
        chatInputVariable: typeof tr.chatInputVariable === 'string' && tr.chatInputVariable.trim() ? tr.chatInputVariable.trim() : 'input',
      },
    };
  }
  if (tr.type === 'system') {
    const event = typeof tr.systemEvent === 'string' ? tr.systemEvent.trim().toLowerCase() : '';
    if (!(SYSTEM_EVENTS as readonly string[]).includes(event)) {
      return { ok: false, error: `System trigger needs "systemEvent": one of ${SYSTEM_EVENTS.map((e) => `"${e}"`).join(', ')}` };
    }
    return { ok: true, trigger: { type: 'system', systemEvent: event as SystemEvent } };
  }
  if (tr.type === 'file') return validateFileTrigger(tr);
  if (tr.type === 'message') return validateMessageTrigger(tr);
  return { ok: false, error: `Unknown trigger type "${String(tr.type)}" — use "manual", "hotkey", "cron", "bot", "chat", "system", "file" or "message"` };
}
