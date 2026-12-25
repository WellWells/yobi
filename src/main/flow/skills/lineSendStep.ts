import { config as appConfig } from '../../config';
import { resolveSafeLocalAttachment } from '../../attachmentGuard';
import { imageMime } from '../../botChat/imageDelivery';
import { sendLog } from '../../helpers';
import { isLineError, LINE_FIREWALL_BLOCKED_TEXT, LineError, lineLoginEndedError } from '../../line/errors';
import { formatLineText } from '../../line/format';
import { appLinePcInUse, appPcNow, flowLineAccount, resolveAppLineAccount } from '../../line/flowLineAccount';
import type { LineService } from '../../line/lineService';
import { createLineSelfSender } from '../../lineSelf/sender';
import { LINE_SELF_MAX_RECIPIENTS, splitTargets } from '../../../shared/botRecipients';
import { FlowAbortError } from '../runtime';
import type { FlowExecutorDeps } from '../types';
import { FlowUserError, markPartlyDelivered } from '../userError';
import { namedLineError, unnamedForOthers } from './lineChatNames';
import { linePcMissing, writtenLineAccount } from './lineStepAccount';

const CHAT_ID = /^[cru][0-9a-f]{32}$/i;

type Service = Pick<LineService, 'send' | 'sendFiles' | 'getReader' | 'beginCall' | 'endCall'>;

export function lineSendRecipients(raw: string): string[] {
  return [...new Set(splitTargets(raw))];
}

function allowlistOf(config: Record<string, string>): string[] {
  try {
    const parsed: unknown = JSON.parse(config.__attachmentAllowlist ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

async function outgoing(config: Record<string, string>): Promise<{ text: string; files: string[] }> {
  const allowlist = allowlistOf(config);
  const links: string[] = [];
  const files: string[] = [];
  for (const item of (config.attachment ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean)) {
    if (!/^https?:\/\//i.test(item)) {
      files.push(await resolveSafeLocalAttachment(item, allowlist));
      continue;
    }
    const photo = imageMime(item) ? await (await import('../../lineSelf/pictures')).appLinePictureFile(item, sendLog) : '';
    if (photo) files.push(photo);
    else links.push(item);
  }
  const text = formatLineText([(config.message ?? '').trim(), ...links].filter(Boolean).join('\n'));
  return { text: text.trim() ? text : '', files };
}

function checkedRecipients(config: Record<string, string>): string[] {
  if ((config.__toTemplate ?? config.to ?? '').includes('{{')) {
    throw new FlowUserError('flow.error.lineSendVariableRecipient', {}, 'line_send: the chats must be written in the step, not filled in by a variable — pick them in the step');
  }
  const recipients = lineSendRecipients(config.to ?? '');
  if (recipients.length === 0) throw new FlowUserError('flow.error.requiredLineSendTo', {}, 'line_send: no chat to send to');
  if (recipients.length > LINE_SELF_MAX_RECIPIENTS) {
    const vars = { count: String(recipients.length), max: String(LINE_SELF_MAX_RECIPIENTS) };
    throw new FlowUserError('flow.error.lineSendTooManyRecipients', vars, `line_send: this step names ${vars.count} chats; one step may send to at most ${vars.max}, so nothing was sent`);
  }
  return recipients;
}

async function chatName(service: Service, chat: string): Promise<string> {
  if (!CHAT_ID.test(chat)) return chat;
  try {
    const { lineSelfTargets } = await import('../../lineSelf/targets');
    return lineSelfTargets(await service.getReader()).find((target) => target.id === chat)?.name ?? '';
  } catch {
    return '';
  }
}

function lineNotRunning(): FlowUserError {
  return new FlowUserError('flow.error.lineSelfLineNotRunning', {}, 'LINE for PC is not running on this computer: open LINE, sign in, then run again');
}

async function refusal(err: unknown, chat: string, service: Service, onPc: boolean): Promise<unknown> {
  if (!(err instanceof LineError)) return err;
  const named = async (key: string, english: string): Promise<FlowUserError> => namedLineError(key, await chatName(service, chat), english);
  switch (err.code) {
    case 'LINE_NOT_RUNNING':
      return lineNotRunning();
    case 'TOKEN_NOT_FOUND':
      return onPc ? lineNotRunning() : named('flow.error.lineSendFailed', `line_send: LINE refused the send to ${chat} (${err.message})`);
    case 'CHAT_NOT_FOUND':
      return named('flow.error.lineSendChatNotFound', `line_send: LINE has no chat ${chat} on this account yet — open it once in LINE, then run again`);
    case 'CHAT_AMBIGUOUS':
      return new FlowUserError('flow.error.lineSendChatAmbiguous', { name: chat }, `line_send: several LINE chats are named ${chat} — pick the chat again in the step`);
    case 'E2EE_KEY_MISSING':
      return named('flow.error.lineSelfKeyMissing', `LINE has no key for ${chat} yet: open that chat once in LINE, then run again`);
    case 'E2EE_DISABLED':
      return named('flow.error.lineSelfSealingOff', `${chat} has Letter Sealing off, so Yobi sends no files there`);
    case 'SEND_UNCERTAIN':
      return named('flow.error.lineSendUncertain', `line_send: LINE did not say whether the message reached ${chat} (${err.message})`);
    case 'SEND_FAILED':
      return err.message.includes(LINE_FIREWALL_BLOCKED_TEXT) ? err : named('flow.error.lineSendFailed', `line_send: LINE refused the send to ${chat} (${err.message})`);
    default:
      return err;
  }
}

export async function execLineSend(
  config: Record<string, string>,
  deps: FlowExecutorDeps,
  signal: AbortSignal | undefined,
): Promise<string> {
  if (!appConfig.lineReaderEnabled) {
    throw new FlowUserError('flow.error.lineReaderOff', {}, 'the LINE connector is off — enable it in Settings before a flow can send LINE messages');
  }
  const recipients = checkedRecipients(config);
  const { text, files } = await outgoing(config);
  if (!text && files.length === 0) throw new FlowUserError('flow.error.requiredBotMessage', {}, 'line_send: the message and the attachment are both empty, so nothing was sent');

  const account = await flowLineAccount(writtenLineAccount(config), resolveAppLineAccount, appLinePcInUse, appPcNow);
  const { getSharedLineAccounts, getSharedLineService } = await import('../../line/sharedService');
  let service: Service = getSharedLineService();
  let giveBack: (() => void) | undefined;
  if (account) {
    if (account.signedOut && account.ended) throw lineLoginEndedError();
    if (account.signedOut) {
      throw new FlowUserError('flow.error.lineSendSignedOut', { name: account.name }, `line_send: the LINE account ${account.name} is signed out on this computer — sign it in again in Settings`);
    }
    if (account.forPc) sendLog(`[line_send] LINE for PC is signed out; sending as the same LINE user's account signed in from Yobi (${account.name})`);
    const registry = getSharedLineAccounts();
    for (const note of await registry.ensureFresh(account.id)) sendLog(`[line_send] ${account.name}: ${note}`);
    service = registry.service(account.id);
    service.beginCall();
    giveBack = () => service.endCall();
  }
  try {
    const own = service;
    await own.getReader().catch(async (err: unknown) => {
      throw await refusal(account ? err : await linePcMissing(err), '', own, !account);
    });
    const sender = createLineSelfSender({
      send: (req) => own.send(req),
      sendFiles: (req) => own.sendFiles(req),
      scanTokens: account ? async () => [] : async () => (await import('../../line/tokenExtractor')).extractAccessTokens(),
      photoFile: async (file) => (await import('../../lineSelf/pictures')).appLinePhotoFile(file, sendLog),
      onLog: sendLog,
    });
    const failures: unknown[] = [];
    let delivered = 0;
    for (const chat of recipients) {
      if (signal?.aborted) throw new FlowAbortError();
      deps.onMaybeDelivered?.(true);
      try {
        if (text) await sender.send(chat, text, { signal });
        if (text) delivered++;
        if (signal?.aborted && files.length > 0) throw new FlowAbortError();
        const went = files.length > 0 ? await sender.sendFiles(chat, files, { signal, imageCompression: config.imageCompression }) : 0;
        if (!text && went > 0) delivered++;
        if (went < files.length) {
          const count = String(files.length - went);
          throw new FlowUserError('flow.error.lineSendFilesUnsent', { count }, `line_send: ${count} file(s) did not go to ${chat}; the reason is in the log`);
        }
        sendLog(`📤 [line_send] Sent to ${chat}${files.length > 0 ? ` with ${files.length} file(s)` : ''}`);
      } catch (err: unknown) {
        if (isLineError(err) && err.code === 'SEND_UNCERTAIN') delivered++;
        deps.onMaybeDelivered?.(delivered > 0);
        if (err instanceof FlowAbortError) throw err;
        sendLog(`⚠️ [line_send] Could not send to ${chat}: ${err instanceof Error ? err.message : String(err)}`);
        failures.push(await unnamedForOthers(await refusal(err, chat, own, !account), config, deps));
      }
    }
    if (failures.length > 0) {
      const first = failures[0];
      throw delivered > 0 && first instanceof Error ? markPartlyDelivered(first) : first;
    }
    return text;
  } finally {
    giveBack?.();
  }
}
