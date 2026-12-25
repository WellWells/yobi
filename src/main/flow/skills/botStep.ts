import { HttpError } from 'grammy';
import { BOT_PLATFORM_NAMES, parseBotPlatform, isSocketBotPlatform } from '../../../shared/types';
import type { BotPlatform } from '../../../shared/types';
import {
  EMPTY_RECIPIENT_DIRECTORY, botStepTargets, isRecipientId, pairedEntries, resolveTargetsForSend,
  splitTargets,
} from '../../../shared/botRecipients';
import type { RecipientDirectory } from '../../../shared/botRecipients';
import { imageMime } from '../../botChat/imageDelivery';
import { sendLog } from '../../helpers';
import type { BotSendExtras, FlowExecutorDeps, TelegramSendAs } from '../types';
import { FlowUserError, isPartlyDelivered, markPartlyDelivered } from '../userError';
import * as fs from 'node:fs/promises';
import { getLangCache, t } from '../../i18n';
import { formatLimit, formatMegabytes, parseFlowButtons, withButtonLinks } from '../../../shared/ytdl';
import { telegramSendLimitBytes } from '../../telegram/largeUpload';
import { isPhotoRefused } from '../../telegram/photoRefused';
import { sendToEach, sendersUntil } from './botSenders';
import { parseJsonStringArray } from '../../../shared/urlRows';
import { inferTelegramSendAs } from '../interpolation';
import { attachmentAllowlist, nothingToSend } from './botStepAttachments';
import { lineChoices, execBotLine } from './botStepLine';
import { execBotSocket } from './botStepSocket';

function resolveAttachmentSendAs(
  attachmentType: string | undefined,
  attachment: string,
): TelegramSendAs {
  const choice = (attachmentType ?? 'auto').toLowerCase();
  if (choice === 'photo') return 'photo';
  if (choice === 'document') return 'document';
  if (choice === 'video') return 'video';
  if (choice === 'audio') return 'audio';
  if (/^https?:\/\//i.test(attachment)) return 'auto';
  return inferTelegramSendAs(attachment);
}

function resolveBotPlatform(config: Record<string, string>): BotPlatform {
  return parseBotPlatform(config.platform) ?? parseBotPlatform(config.__triggerPlatform) ?? 'telegram';
}

function stepButtons(config: Record<string, string>): BotSendExtras | undefined {
  const items = withButtonLinks(parseFlowButtons(config.buttons ?? ''), config.buttonLinks);
  if (items.length === 0) return undefined;
  const flowId = (config.__flowId ?? '').trim();
  if (!flowId || !(config.__botCommand ?? '').trim()) {
    sendLog('⚠️ [Bot] Buttons skipped — they rerun the flow\'s bot command, and this flow has none');
    return undefined;
  }
  const userId = Number(config.__triggerUserId);
  return { buttons: { flowId, items, ...(Number.isSafeInteger(userId) && userId !== 0 ? { userId } : {}) } };
}

function triggerMessageIn(config: Record<string, string>, chatId: number): number | undefined {
  const messageId = Number(config.__triggerMessageId);
  if (!Number.isSafeInteger(messageId) || messageId <= 0) return undefined;
  return (config.__triggerChatId ?? '').trim() === String(chatId) ? messageId : undefined;
}

function extrasFor(config: Record<string, string>, extras: BotSendExtras | undefined, chatId: number): BotSendExtras | undefined {
  const replyTo = replacesTrigger(config) ? undefined : triggerMessageIn(config, chatId);
  return replyTo ? { ...extras, replyTo } : extras;
}

function replacesTrigger(config: Record<string, string>): boolean {
  const value = (config.replaceTrigger ?? '').trim().toLowerCase();
  return (value === 'true' || value === '1') && config.__triggerIsInput === '1';
}

function replacesPressedVideo(config: Record<string, string>): boolean {
  const value = (config.replaceVideo ?? '').trim().toLowerCase();
  return (value === 'true' || value === '1') && config.__triggerIsVideo === '1';
}

function replacesPressedText(config: Record<string, string>): boolean {
  const value = (config.replaceText ?? '').trim().toLowerCase();
  return (value === 'true' || value === '1') && config.__triggerIsText === '1';
}

async function deleteReplacedTrigger(config: Record<string, string>, deps: FlowExecutorDeps, sentTo: readonly number[]): Promise<void> {
  if (!replacesTrigger(config) || !deps.deleteTelegramMessage) return;
  const chatId = Number(config.__triggerChatId);
  const messageId = sentTo.includes(chatId) ? triggerMessageIn(config, chatId) : undefined;
  if (messageId === undefined) return;
  const deleted = await deps.deleteTelegramMessage(chatId, messageId).catch(() => false);
  sendLog(deleted
    ? `🧹 [Bot] Deleted message ${messageId} in chat ${chatId}: the answer took its place`
    : `⚠️ [Bot] Could not delete message ${messageId} in chat ${chatId} (no right to here, or too old) — left as it is`);
}

async function requireTelegramSize(attachment: string, producedFiles: readonly string[]): Promise<void> {
  if (!producedFiles.includes(attachment) || imageMime(attachment)) return;
  let size: number;
  try {
    size = (await fs.stat(attachment)).size;
  } catch {
    return;
  }
  const limit = telegramSendLimitBytes();
  if (size <= limit) return;
  throw new FlowUserError(
    'flow.error.botFileTooLarge',
    { size: formatMegabytes(size), limit: formatLimit(limit) },
    `The file is ${formatMegabytes(size)}; this Telegram bot can send up to ${formatLimit(limit)}`,
  );
}

export async function execBot(
  config: Record<string, string>,
  stepDeps: FlowExecutorDeps,
  signal?: AbortSignal,
): Promise<string> {
  const deps = sendersUntil(stepDeps, signal);
  const message = config.message ?? '';
  const explicitAttachment = (config.attachment ?? '').trim();
  const legacyMagicPath = (config.__magicUploadPath ?? '').trim();
  const legacyMagicCaption = (config.__magicUploadCaption ?? '').trim();

  const platform = resolveBotPlatform(config);
  const tokens = splitTargets(botStepTargets(config));
  const written = platform === 'lineSelf' ? writtenInStep(config) : undefined;
  const { targets: rawTargets, everyone, picked } = await resolveNamedRecipients(tokens, platform, deps, written);
  const originalChatIdsTemplate = (config.__originalChatIdsTemplate ?? '').trim();

  if (platform === 'line') {
    const choices = lineChoices(message, config);
    return execBotLine(deps, config, signal, {
      message: choices.message,
      cards: choices.cards,
      cardsFallback: choices.fallback,
      cardsAltText: message,
      menu: choices.menu,
      menuText: message,
      attachmentType: (config.attachmentType ?? '').trim(),
      explicitAttachment,
      preview: config.preview ?? '',
      legacyMagicPath,
      legacyMagicCaption,
      rawTargets,
      originalChatIdsTemplate,
      everyone,
    });
  }

  if (isSocketBotPlatform(platform)) {
    return execBotSocket(platform, config, deps, {
      message, explicitAttachment, legacyMagicPath, legacyMagicCaption, rawTargets, originalChatIdsTemplate, everyone, picked,
    }, signal);
  }

  const explicitIds = rawTargets
    .map(Number)
    .filter((n) => Number.isFinite(n) && n !== 0);

  const invalidTargets = rawTargets.filter((value) => {
    const numeric = Number(value);
    return !Number.isFinite(numeric) || numeric === 0;
  });
  if (invalidTargets.length > 0) {
    sendLog(`⚠️ [Bot] Ignoring non-numeric Telegram recipient(s): ${invalidTargets.join(', ')} — pick the target from the recipient picker`);
  }

  const chatIdsWereConfiguredButEmpty = originalChatIdsTemplate !== '' && explicitIds.length === 0 && !everyone;

  if (chatIdsWereConfiguredButEmpty) {
    sendLog('⚠️ [Bot] chatIds resolved to empty (no trigger context) — skipping send');
    return explicitAttachment || message || legacyMagicPath;
  }

  const sending = { signal, onMaybeDelivered: deps.onMaybeDelivered, endsAll: (err: unknown) => err instanceof HttpError };
  async function broadcast(
    onChat: (chatId: number) => Promise<void>,
    onUser: (user: { userId: number; username?: string; firstName?: string }) => Promise<void>,
  ): Promise<void> {
    if (explicitIds.length > 0) {
      await sendToEach(explicitIds, onChat, sending);
      return;
    }
    const pairedUsers = deps.getPairedUsers?.() ?? [];
    if (pairedUsers.length === 0) {
      throw new FlowUserError('flow.error.noPairedUsers', { bot: 'Telegram' }, 'No paired Telegram users found');
    }
    await sendToEach(pairedUsers, onUser, sending);
  }

  const extras = stepButtons(config);
  const attachment = explicitAttachment || legacyMagicPath;
  let unsentPicture: Error | null = null;
  const wordsInstead = async (err: unknown, target: number, text: string | undefined, label: string): Promise<void> => {
    signal?.throwIfAborted();
    if (err instanceof Error && isPartlyDelivered(err)) {
      sendLog(`⚠️ [Bot] Not everything was sent to ${label} (${err.message})`);
      unsentPicture ??= err;
      return;
    }
    if (!text || !deps.sendTelegramMessage || !(err instanceof Error) || err instanceof HttpError) throw err;
    sendLog(`⚠️ [Bot] Picture not sent to ${label} (${err.message}); sending the text without it`);
    await deps.sendTelegramMessage(target, text, extrasFor(config, extras, target));
    unsentPicture ??= markPartlyDelivered(err);
  };
  const album = attachment.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (album.length > 1) {
    if (!deps.sendTelegramAlbum) throw new Error('sendTelegramAlbum not configured in FlowExecutorDeps');
    const sendAlbum = deps.sendTelegramAlbum;
    const authorizedPaths = attachmentAllowlist(config);
    for (const file of album) await requireTelegramSize(file, authorizedPaths);
    const text = (explicitAttachment ? message : legacyMagicCaption).trim() || undefined;
    const textAfter = (config.albumText ?? '').trim() === 'after' && text ? text : '';
    const caption = textAfter ? undefined : text;
    const items = extras?.buttons?.items ?? [];
    const buttonsLine = items.length === 1
      ? t(getLangCache(), 'flow.bot.albumButton', { label: items[0].label })
      : t(getLangCache(), 'flow.bot.albumButtons');
    const followUp = textAfter || (extras ? buttonsLine : '');
    const sendFollowUp = followUp ? deps.sendTelegramMessage : undefined;
    const albumTo = (target: number): Promise<void> => {
      const replyTo = replacesTrigger(config) ? undefined : triggerMessageIn(config, target);
      if (config.attachmentType === 'document' && album.some((file) => imageMime(file))) {
        return sendAlbum(target, album, caption, authorizedPaths, replyTo, config.imageCompression || undefined, true);
      }
      if (config.imageCompression) return sendAlbum(target, album, caption, authorizedPaths, replyTo, config.imageCompression);
      return replyTo ? sendAlbum(target, album, caption, authorizedPaths, replyTo) : sendAlbum(target, album, caption, authorizedPaths);
    };
    const pictures = album.some((file) => imageMime(file));
    const toChat = async (target: number, label: string): Promise<void> => {
      try {
        await albumTo(target);
      } catch (err: unknown) {
        const partly = isPartlyDelivered(err);
        if (!pictures && !partly) throw err;
        await wordsInstead(err, target, text, label);
        if (!partly) return;
      }
      if (sendFollowUp) await sendFollowUp(target, followUp, extras);
    };
    await broadcast(
      (chatId) => toChat(chatId, `chat ${chatId}`),
      (user) => toChat(user.userId, `user ${user.userId}`),
    );
    if (unsentPicture) throw unsentPicture;
    sendLog(`📤 [Bot] Sent an album of ${album.length} files${sendFollowUp ? (textAfter ? ', its text after it' : ', its buttons after it') : ''}`);
    await deleteReplacedTrigger(config, deps, explicitIds);
    return attachment;
  }
  if (attachment) {
    if (!deps.sendTelegramFile) throw new Error('sendTelegramFile not configured in FlowExecutorDeps');
    const sendFile = deps.sendTelegramFile;
    const sendMessageFallback = deps.sendTelegramMessage;
    const sendAs = resolveAttachmentSendAs(config.attachmentType, attachment);
    const text = (explicitAttachment ? message : legacyMagicCaption).trim();
    const caption = text || undefined;
    const isRemote = /^https?:\/\//i.test(attachment);
    const authorizedPaths = attachmentAllowlist(config);
    await requireTelegramSize(attachment, authorizedPaths);

    const sendToTarget = async (target: number, label: string): Promise<void> => {
      const pressed = replacesPressedVideo(config) && sendAs === 'video' && !isRemote ? triggerMessageIn(config, target) : undefined;
      if (pressed !== undefined && deps.editTelegramVideo) {
        try {
          await deps.editTelegramVideo(target, pressed, attachment, caption, authorizedPaths, extras);
          sendLog(`📤 [Bot] Put ${attachment} in place of the video of message ${pressed} in ${label}`);
          return;
        } catch (err: unknown) {
          signal?.throwIfAborted();
          sendLog(`⚠️ [Bot] Could not edit message ${pressed} in ${label} (${err instanceof Error ? err.message : String(err)}); sending the video as a new message`);
        }
      }
      const base = extrasFor(config, extras, target);
      const targetExtras = config.imageCompression ? { ...base, imageCompression: config.imageCompression } : base;
      try {
        await sendFile(target, attachment, sendAs, caption, authorizedPaths, targetExtras);
        sendLog(`📤 [Bot] Sent ${sendAs} to ${label}: ${attachment}`);
      } catch (err: unknown) {
        signal?.throwIfAborted();
        const reason = err instanceof Error ? err.message : String(err);
        if (isRemote && caption && sendMessageFallback) {
          sendLog(`⚠️ [Bot] ${sendAs} send failed (${reason}); resending as text without the image`);
          await sendMessageFallback(target, caption, targetExtras);
          sendLog(`📤 [Bot] Sent text (no image) to ${label}`);
          return;
        }
        if (isRemote || !imageMime(attachment)) throw err;
        if (sendAs === 'photo' && config.attachmentType !== 'photo' && isPhotoRefused(err)) {
          sendLog(`⚠️ [Bot] Photo refused (${reason}); sending it as a file`);
          try {
            await sendFile(target, attachment, 'document', caption, authorizedPaths, targetExtras);
            return;
          } catch (fileErr: unknown) {
            return wordsInstead(fileErr, target, caption, label);
          }
        }
        await wordsInstead(err, target, caption, label);
      }
    };

    await broadcast(
      (chatId) => sendToTarget(chatId, `chat ${chatId}`),
      (user) => sendToTarget(user.userId, `user ${user.userId}`),
    );
    if (unsentPicture) throw unsentPicture;
    await deleteReplacedTrigger(config, deps, explicitIds);
    return attachment;
  }

  if (!message.trim()) throw nothingToSend();
  if (!deps.sendTelegramMessage) throw new Error('Telegram bot is not configured in FlowExecutorDeps');
  const sendMessage = deps.sendTelegramMessage;
  const editPressed = async (chatId: number): Promise<boolean> => {
    const pressed = replacesPressedText(config) ? triggerMessageIn(config, chatId) : undefined;
    if (pressed === undefined || !deps.editTelegramText) return false;
    try {
      await deps.editTelegramText(chatId, pressed, message, extras);
      sendLog(`📤 [Bot] Put the new text in place of message ${pressed} in chat ${chatId}`);
      return true;
    } catch (err: unknown) {
      signal?.throwIfAborted();
      sendLog(`⚠️ [Bot] Could not edit message ${pressed} in chat ${chatId} (${err instanceof Error ? err.message : String(err)}); sending a new message`);
      return false;
    }
  };
  await broadcast(
    async (chatId) => {
      if (await editPressed(chatId)) return;
      await sendMessage(chatId, message, extrasFor(config, extras, chatId));
      sendLog(`📤 [Bot] Sent to chat ${chatId}`);
    },
    async (user) => {
      await sendMessage(user.userId, message, extrasFor(config, extras, user.userId));
      sendLog(`📤 [Bot] Sent to user ${user.userId} (${user.username ?? user.firstName ?? ''})`);
    },
  );
  await deleteReplacedTrigger(config, deps, explicitIds);
  return message;
}

async function resolveNamedRecipients(
  tokens: string[],
  platform: BotPlatform,
  deps: FlowExecutorDeps,
  written: (token: string) => boolean = () => true,
): Promise<{ targets: string[]; everyone: boolean; picked: ReadonlySet<string> }> {
  const own = tokens.filter(written);
  const filled = tokens.filter((token) => !written(token));
  if (tokens.every((token) => isRecipientId(token, platform))) return { targets: tokens, everyone: false, picked: new Set(own) };
  const directory = await recipientDirectory(deps);
  const mine = resolveTargetsForSend(own, platform, directory);
  const theirs = resolveTargetsForSend(filled, platform, { ...directory, entries: pairedEntries(directory) });
  const everyone = mine.everyone || theirs.everyone;
  const targets = everyone ? [] : [...new Set([...mine.targets, ...theirs.targets])];
  const missing = [...mine.missing, ...theirs.missing];
  if (missing.length > 0) {
    const bot = BOT_PLATFORM_NAMES[platform];
    const names = missing.join(', ');
    if (targets.length === 0 && !everyone) {
      throw new FlowUserError('flow.error.botRecipientUnknown', { names, bot }, `No paired ${bot} chat matches: ${names}`);
    }
    sendLog(`⚠️ [Bot] No paired ${bot} chat matches ${names} — sending to the others`);
  }
  return { targets, everyone, picked: new Set(mine.targets) };
}

async function recipientDirectory(deps: FlowExecutorDeps): Promise<RecipientDirectory> {
  return deps.getBotRecipients ? deps.getBotRecipients().catch(() => EMPTY_RECIPIENT_DIRECTORY) : EMPTY_RECIPIENT_DIRECTORY;
}

export function writtenInStep(config: Record<string, string>): (token: string) => boolean {
  const template = config.__originalChatIdsTemplate;
  if (template === undefined) return () => true;
  const chosen = parseJsonStringArray(config.__chosenRecipients ?? '') ?? [];
  const written = new Set([...splitTargets(template).filter((token) => !token.includes('{{')), ...chosen]);
  const asking = (config.__triggerChatId ?? '').trim();
  return (token) => written.has(token) || (asking !== '' && token === asking);
}
