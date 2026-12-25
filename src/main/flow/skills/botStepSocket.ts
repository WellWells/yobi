import { BOT_PLATFORM_NAMES } from '../../../shared/types';
import type { SocketBotPlatform } from '../../../shared/types';
import { LINE_SELF_MAX_RECIPIENTS } from '../../../shared/botRecipients';
import { resolveSafeLocalAttachment } from '../../attachmentGuard';
import { imageMime } from '../../botChat/imageDelivery';
import { unnamedForOthers } from './lineChatNames';
import { writtenLineAccount } from './lineStepAccount';
import { sendLog } from '../../helpers';
import type { FlowExecutorDeps } from '../types';
import { FlowUserError } from '../userError';
import { parseFlowButtons } from '../../../shared/ytdl';
import { appLinePcInUse, appPcNow, flowLineAccount, isPcAccount, resolveAppLineAccount } from '../../line/flowLineAccount';
import { lineLoginEndedError } from '../../line/errors';
import { lineSelfChatKey } from '../../lineSelf/accountKeys';
import { isBuiltinFlowId } from '../../../shared/builtinFlows';
import { sendToEach } from './botSenders';
import { lines, attachmentAllowlist, nothingToSend } from './botStepAttachments';

async function lineSelfStepAccount(config: Record<string, string>, deps: FlowExecutorDeps): Promise<{ id: string; name: string } | null> {
  const arg = writtenLineAccount(config);
  const account = await namedLogin(arg, deps);
  if (account?.signedOut && account.ended) throw lineLoginEndedError();
  if (account?.signedOut) {
    throw new FlowUserError('flow.error.lineSendSignedOut', { name: account.name }, `The LINE account ${account.name} is signed out on this computer: sign it in again in Settings`);
  }
  return account;
}

async function namedLogin(arg: string, deps: FlowExecutorDeps): Promise<{ id: string; name: string; signedOut?: true; ended?: true } | null> {
  if (deps.lineAccount) return isPcAccount(arg) ? null : deps.lineAccount(arg);
  const account = await flowLineAccount(arg, resolveAppLineAccount, appLinePcInUse, appPcNow);
  return account?.forPc ? null : account;
}

function inLineAccount(account: string, chatId: string): string {
  return chatId.includes('/') ? chatId : lineSelfChatKey(account, chatId);
}

function namedAccountOff(err: unknown, account: { id: string; name: string } | null): unknown {
  if (!account || !(err instanceof FlowUserError) || err.key !== 'flow.error.lineSelfAccountOff') return err;
  return new FlowUserError(err.key, { name: account.name }, err.message);
}

interface SocketSendParts {
  message: string;
  explicitAttachment: string;
  legacyMagicPath: string;
  legacyMagicCaption: string;
  rawTargets: string[];
  originalChatIdsTemplate: string;
  everyone: boolean;
  picked: ReadonlySet<string>;
}

export async function execBotSocket(
  platform: SocketBotPlatform,
  config: Record<string, string>,
  deps: FlowExecutorDeps,
  parts: SocketSendParts,
  signal?: AbortSignal,
): Promise<string> {
  const name = BOT_PLATFORM_NAMES[platform];
  const { message, explicitAttachment, legacyMagicPath, legacyMagicCaption, rawTargets } = parts;
  const attachment = explicitAttachment || legacyMagicPath;
  if (parts.originalChatIdsTemplate !== '' && rawTargets.length === 0 && !parts.everyone) {
    sendLog(`⚠️ [Bot] ${name} recipients resolved to empty (no trigger context) — skipping send`);
    return attachment || message;
  }
  if (!deps.sendSocketBot) throw new Error(`${name} bot is not configured in FlowExecutorDeps`);
  const recipients = [...new Set(rawTargets.length > 0
    ? rawTargets
    : (deps.getSocketBotPairedUsers?.(platform) ?? []).map((user) => user.userId))];
  if (recipients.length === 0) {
    throw new FlowUserError('flow.error.noPairedUsers', { bot: name }, `No paired ${name} users found`);
  }
  if (platform === 'lineSelf' && recipients.length > LINE_SELF_MAX_RECIPIENTS) {
    const vars = { count: String(recipients.length), max: String(LINE_SELF_MAX_RECIPIENTS) };
    throw new FlowUserError('flow.error.lineSelfTooManyRecipients', vars, `This LINE PC step names ${vars.count} chats; one step may send to at most ${vars.max}, so nothing was sent`);
  }
  const account = platform === 'lineSelf' ? await lineSelfStepAccount(config, deps) : null;

  const caption = attachment ? (explicitAttachment ? message : legacyMagicCaption).trim() : message;
  const allowlist = attachmentAllowlist(config);
  const photo = (config.attachmentType ?? '').trim() === 'photo';
  const files: string[] = [];
  const links: string[] = [];
  const pictures: string[] = [];
  for (const item of lines(attachment).filter(Boolean)) {
    if (/^https?:\/\//i.test(item)) (photo || imageMime(item) ? pictures : links).push(item);
    else files.push(await resolveSafeLocalAttachment(item, allowlist));
  }
  const text = [caption.trim(), ...links].filter(Boolean).join('\n');
  const buttons = socketButtons(config);
  if (!text && files.length === 0 && pictures.length === 0) throw nothingToSend();

  const send = deps.sendSocketBot;
  const askingChat = (config.__triggerChatId ?? '').trim();
  const askingMessage = (config.__triggerMessageId ?? '').trim();
  await sendToEach(recipients, async (chatId) => {
    const target = account ? inLineAccount(account.id, chatId) : chatId;
    try {
      await send(platform, target, {
        text,
        ...(files.length > 0 ? { files } : {}),
        ...(pictures.length > 0 ? { pictures } : {}),
        ...(config.imageCompression ? { imageCompression: config.imageCompression } : {}),
        ...(signal ? { signal } : {}),
        ...(buttons.length > 0 ? { buttons } : {}),
        ...(askingMessage && chatId === askingChat ? { replyTo: askingMessage } : {}),
        ...(platform === 'lineSelf' && parts.picked.has(chatId) ? { picked: true as const } : {}),
      });
    } catch (err: unknown) {
      throw platform === 'lineSelf' ? await unnamedForOthers(namedAccountOff(err, account), config, deps) : err;
    }
    sendLog(`📤 [Bot] Sent to ${name} chat ${target}${files.length > 0 ? ` with ${files.length} file(s)` : ''}`);
  }, { signal, onMaybeDelivered: deps.onMaybeDelivered });
  return attachment || message;
}

function socketButtons(config: Record<string, string>): Array<{ label: string; line: string; rowStart?: boolean }> {
  const items = parseFlowButtons(config.buttons ?? '');
  const command = (config.__botCommand ?? '').trim();
  if (items.length === 0 || !command) return [];
  const builtin = isBuiltinFlowId((config.__flowId ?? '').trim());
  return items.map((b) => ({ label: b.label, line: builtin ? b.input : `/${command} ${b.input}`, ...(b.rowStart ? { rowStart: true } : {}) }));
}
