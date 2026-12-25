import { splitChatMessage } from '../botChat/chatMarkdown';
import { InputFile, InputMediaBuilder } from 'grammy';
import type { TelegramReplyTarget } from '../../shared/types';
import type { MemoryNote } from '../../shared/userMemory';
import { resolveSafeLocalAttachment } from '../attachmentGuard';
import { t } from '../i18n';
import { getErrorMessage } from './errors';
import {
  escapeTelegramHtml, extractResponseSection, formatResponseForTelegramHtml, telegramCompactChunks,
  telegramVerbatimMessage, telegramVisibleLength, truncateText, TELEGRAM_CAPTION_LIMIT,
} from './formatter';
import { pageAnalyzeChoice, pageForwardFolded } from '../botChat/pageForward';
import { PAGE_ANALYZE_FLOW_ID } from '../../shared/pageAnalyzeLine';
import { PLACE_FLOW_ID } from '../../shared/placeLine';
import { placeCardChoices } from '../botChat/placeCard';
import { YTDL_FLOW_ID } from '../../shared/builtinFlows';
import type { AnswerVideoList, BotPageForward, PlaceCard } from '../../shared/types';
import type { BotBuiltinRunResult } from '../botBuiltinCommands';
import { numberedQuestion } from '../flow/agent/shellApproval';
import { imageMime, outgoingFile } from '../botChat/imageDelivery';
import { memoryUndoKeyboard } from './memoryUndo';
import { askKeyboard, clearRetiredButtons, noteAskMessage, retireAskButtons } from './askButtons';
import type { BotSendExtras } from '../flow/types';
import { TELEGRAM_ALBUM_MAX } from '../../shared/ytdl';
import {
  TELEGRAM_MSG_LIMIT, COMPACT_CHUNK_CHARS, COMPACT_MAX_MESSAGES, safeSendMessage, quoteOf, sendProactive,
  renderCompactChunk,
} from './sendText';
import type { TelegramMessagingContext, TelegramInlineKeyboard } from './sendText';
import { fileIsGif, sendProactiveFile } from './sendFile';
import type { CaptionOpts } from './sendAlbum';

export { COMPACT_CHUNK_CHARS, safeSendMessage, replyMarkupFor, sendProactive, renderCompactChunk } from './sendText';
export type { TelegramMessagingContext } from './sendText';
export { videoMeta, largeFileId, overUploadLimit, flowCaptionHtml, sendProactiveFile } from './sendFile';
export { sendProactiveAlbum } from './sendAlbum';

const TELEGRAM_RESULT_MAX = 2600;

function commandLabel(s: Record<string, string>, command: string): string {
  return command === 'direct' ? t(s, 'telegram.msg.directLabel') : command;
}

export async function sendTaskSuccess(
  mctx: TelegramMessagingContext,
  target: TelegramReplyTarget,
  response: string,
  memoryNotes?: readonly MemoryNote[],
): Promise<void> {
  if (!mctx.getBot() || !mctx.isPollerActive()) return;
  const undo = memoryUndoKeyboard(target, memoryNotes, mctx.getStrings());
  await sendCompactReply(mctx, target, extractResponseSection(response, mctx.getStrings()), undo);
  await deleteQueuedMessage(mctx, target);
}

export async function sendPictureReply(
  mctx: TelegramMessagingContext,
  target: TelegramReplyTarget,
  files: readonly string[],
  caption: string,
): Promise<boolean> {
  const bot = mctx.getBot();
  if (!bot || !mctx.isPollerActive() || files.length === 0 || files.length > TELEGRAM_ALBUM_MAX) return false;
  const captionOpts = replyCaption(mctx, caption);
  if (!captionOpts) return false;
  const reply = replyQuote(target);
  let animations: string[] = [];
  try {
    const paths = await Promise.all(files.map((file) => resolveSafeLocalAttachment(file, [...files])));
    const gifAt = await Promise.all(paths.map((file) => fileIsGif(file)));
    const stills = paths.filter((_file, index) => !gifAt[index]);
    animations = paths.filter((_file, index) => gifAt[index]);
    if (stills.length === 0) {
      await bot.api.sendAnimation(target.chatId, new InputFile(animations[0]), { ...captionOpts, ...reply });
      animations = animations.slice(1);
    } else if (stills.length === 1) {
      await bot.api.sendPhoto(target.chatId, new InputFile(stills[0]), { ...captionOpts, ...reply });
    } else {
      const media = stills.map((file, index) => InputMediaBuilder.photo(new InputFile(file), index === 0 ? captionOpts : {}));
      await bot.api.sendMediaGroup(target.chatId, media, reply);
    }
  } catch (err: unknown) {
    mctx.onLog(`[telegram] pictures not sent as the reply: ${getErrorMessage(err)}`);
    return false;
  }
  for (const file of animations) {
    try {
      await bot.api.sendAnimation(target.chatId, new InputFile(file));
    } catch (err: unknown) {
      mctx.onLog(`[telegram] a GIF of the reply was not sent: ${getErrorMessage(err)}`);
    }
  }
  await deleteQueuedMessage(mctx, target);
  return true;
}

function replyCaption(mctx: TelegramMessagingContext, caption: string): CaptionOpts | null {
  const captionSource = extractResponseSection(caption, mctx.getStrings()).trim();
  const captionHtml = captionSource ? formatResponseForTelegramHtml(captionSource) : '';
  if (telegramVisibleLength(captionHtml) > TELEGRAM_CAPTION_LIMIT) return null;
  return captionHtml ? { caption: captionHtml, parse_mode: 'HTML' } : {};
}

function replyQuote(target: TelegramReplyTarget): { reply_parameters?: { message_id: number; allow_sending_without_reply: true } } {
  return target.requestMessageId
    ? { reply_parameters: { message_id: target.requestMessageId, allow_sending_without_reply: true } }
    : {};
}

export async function sendDocumentReply(
  mctx: TelegramMessagingContext,
  target: TelegramReplyTarget,
  file: string,
  caption: string,
): Promise<boolean> {
  const bot = mctx.getBot();
  if (!bot || !mctx.isPollerActive()) return false;
  const captionOpts = replyCaption(mctx, caption);
  if (!captionOpts) return false;
  try {
    const safe = await resolveSafeLocalAttachment(file, [file]);
    const output = await outgoingFile(safe, undefined, mctx.signal);
    await bot.api.sendDocument(target.chatId, new InputFile(output), { ...captionOpts, ...replyQuote(target), ...(imageMime(output) ? { disable_content_type_detection: true } : {}) });
  } catch (err: unknown) {
    mctx.onLog(`[telegram] file not sent as the reply: ${getErrorMessage(err)}`);
    return false;
  }
  await deleteQueuedMessage(mctx, target);
  return true;
}

export async function clearStaleAskButtons(mctx: TelegramMessagingContext, target: TelegramReplyTarget): Promise<void> {
  if (!mctx.pendingAgentAskRunId) return;
  const waiting = mctx.pendingAgentAskRunId(target.chatId, target.userId) ?? undefined;
  await clearRetiredButtons(mctx.getBot()?.api, retireAskButtons(target.chatId, target.userId, waiting), mctx.getStrings());
}

export async function sendBuiltinReply(
  mctx: TelegramMessagingContext,
  target: TelegramReplyTarget,
  result: BotBuiltinRunResult,
): Promise<boolean> {
  if (!result.ok) {
    await clearStaleAskButtons(mctx, target);
    await sendTaskError(mctx, target, { providerLabel: result.providerLabel, message: result.text });
    return true;
  }
  await clearRetiredButtons(mctx.getBot()?.api, retireAskButtons(target.chatId, target.userId), mctx.getStrings());
  if (result.inlineLyrics) {
    const bot = mctx.getBot();
    if (!bot) return false;
    const parts = splitChatMessage(result.text, TELEGRAM_MSG_LIMIT, 'plain');
    for (const [index, part] of parts.entries()) {
      await bot.api.sendMessage(target.chatId, part, index === 0 ? replyQuote(target) : undefined);
    }
    await deleteQueuedMessage(mctx, target);
    return true;
  }
  if (result.pageForward) {
    await sendPageForward(mctx, target, result.pageForward);
    return true;
  }
  if (result.placeCard) {
    await sendPlaceCard(mctx, target, result.placeCard, result.files?.[0]);
    return true;
  }
  if (result.question) return sendQuestionReply(mctx, target, result, result.question);
  if (result.verbatim) return sendVerbatimReply(mctx, target, result);
  if (result.awaitingAnswer) return sendPlainQuestion(mctx, target, result.text);
  await sendTaskSuccess(mctx, target, result.text, result.memoryNotes);
  return true;
}

async function sendPageImages(mctx: TelegramMessagingContext, target: TelegramReplyTarget, images: readonly string[]): Promise<boolean> {
  const bot = mctx.getBot();
  if (!bot || images.length === 0) return false;
  try {
    if (images.length === 1) await bot.api.sendPhoto(target.chatId, images[0], replyQuote(target));
    else await bot.api.sendMediaGroup(target.chatId, images.map((image) => InputMediaBuilder.photo(image)), replyQuote(target));
    return true;
  } catch (err: unknown) {
    mctx.onLog(`[telegram] page pictures not sent: ${String(err)}`);
    return false;
  }
}

async function sendPageForward(mctx: TelegramMessagingContext, target: TelegramReplyTarget, forward: BotPageForward): Promise<void> {
  const quoted = await sendPageImages(mctx, target, forward.images);
  const { label, line } = pageAnalyzeChoice(forward, mctx.getStrings());
  await sendProactive(mctx, target.chatId, pageForwardFolded(forward), {
    buttons: { flowId: PAGE_ANALYZE_FLOW_ID, userId: target.userId, items: [{ label, input: line }] },
    ...(!quoted && target.requestMessageId ? { replyTo: target.requestMessageId } : {}),
  });
  await deleteQueuedMessage(mctx, target);
}

async function sendPlaceCard(mctx: TelegramMessagingContext, target: TelegramReplyTarget, card: PlaceCard, cover: string | undefined): Promise<void> {
  const extras: BotSendExtras = {
    buttons: {
      flowId: PLACE_FLOW_ID,
      userId: target.userId,
      items: placeCardChoices(card, mctx.getStrings()).map(({ label, line }) => ({ label, input: line })),
    },
    ...(target.requestMessageId ? { replyTo: target.requestMessageId } : {}),
  };
  const covered = cover
    ? await sendProactiveFile(mctx, target.chatId, cover, 'photo', card.text, [cover], extras).then(() => true, () => false)
    : false;
  if (!covered) await sendProactive(mctx, target.chatId, card.text, extras);
  await deleteQueuedMessage(mctx, target);
}

export async function sendVideoList(mctx: TelegramMessagingContext, target: TelegramReplyTarget, list: AnswerVideoList, quoted: boolean): Promise<void> {
  await sendProactive(mctx, target.chatId, list.text, {
    ...(list.buttons.length > 0 ? { buttons: { flowId: YTDL_FLOW_ID, userId: target.userId, items: list.buttons } } : {}),
    ...(!quoted && target.requestMessageId ? { replyTo: target.requestMessageId } : {}),
  });
  if (!quoted) await deleteQueuedMessage(mctx, target);
}

async function sendQuestionReply(
  mctx: TelegramMessagingContext,
  target: TelegramReplyTarget,
  result: BotBuiltinRunResult,
  question: NonNullable<BotBuiltinRunResult['question']>,
): Promise<boolean> {
  const bot = mctx.getBot();
  if (!bot || !mctx.isPollerActive()) return false;
  const hint = t(mctx.getStrings(), 'telegram.ask.hint');
  const verbatim = result.verbatim ? telegramVerbatimMessage(`${question.text}\n\n${hint}`) : null;
  if (verbatim && verbatim.text.length > TELEGRAM_MSG_LIMIT) return sendVerbatimReply(mctx, target, result);
  const text = verbatim
    ? verbatim.text
    : `${formatResponseForTelegramHtml(truncateText(question.text.trim(), TELEGRAM_RESULT_MAX))}\n\n<i>${escapeTelegramHtml(hint)}</i>`;
  let messageId: number;
  try {
    const sent = await bot.api.sendMessage(target.chatId, text, {
      ...(verbatim ? (verbatim.entities.length > 0 ? { entities: verbatim.entities } : {}) : { parse_mode: 'HTML' as const }),
      reply_markup: askKeyboard({ runId: question.runId, chatId: target.chatId, userId: target.userId }, question.choices),
      ...quoteOf(target.requestMessageId),
      link_preview_options: { is_disabled: true },
    });
    messageId = sent.message_id;
  } catch (err: unknown) {
    mctx.onLog(`[telegram] failed to send a question with buttons: ${getErrorMessage(err)}`);
    const waiting = mctx.pendingAgentAskRunId?.(target.chatId, target.userId) ?? undefined;
    retireAskButtons(target.chatId, target.userId, waiting === question.runId ? undefined : waiting);
    return verbatim ? false : sendNumberedQuestion(mctx, target, question);
  }
  noteAskMessage(target.chatId, target.userId, messageId);
  mctx.onAgentAskShown?.(target, { messageId, numbered: false });
  await deleteQueuedMessage(mctx, target);
  return true;
}

async function sendPlainQuestion(mctx: TelegramMessagingContext, target: TelegramReplyTarget, text: string): Promise<boolean> {
  const bot = mctx.getBot();
  if (!bot || !mctx.isPollerActive()) return false;
  const s = mctx.getStrings();
  const hint = t(s, 'bot.builtin.answerHint');
  const whole = extractResponseSection(text, s).trim();
  const question = truncateText((whole.endsWith(hint) ? whole.slice(0, -hint.length) : whole).trim(), TELEGRAM_RESULT_MAX);
  const quote = target.requestMessageId ? { reply_parameters: { message_id: target.requestMessageId, allow_sending_without_reply: true } } : {};
  const send = (body: string, html: boolean) => bot.api.sendMessage(target.chatId, body, {
    ...(html ? { parse_mode: 'HTML' as const } : {}),
    ...quote,
    link_preview_options: { is_disabled: true },
  });
  let messageId: number;
  try {
    messageId = (await send(`${formatResponseForTelegramHtml(question)}\n\n<i>${escapeTelegramHtml(hint)}</i>`, true)
      .catch(() => send(`${question}\n\n${hint}`, false))).message_id;
  } catch (err: unknown) {
    mctx.onLog(`[telegram] failed to send a question: ${getErrorMessage(err)}`);
    return false;
  }
  mctx.onAgentAskShown?.(target, { messageId, numbered: true });
  await deleteQueuedMessage(mctx, target);
  return true;
}

async function sendNumberedQuestion(
  mctx: TelegramMessagingContext,
  target: TelegramReplyTarget,
  question: NonNullable<BotBuiltinRunResult['question']>,
): Promise<boolean> {
  const bot = mctx.getBot();
  if (!bot) return false;
  const hint = t(mctx.getStrings(), 'bot.builtin.answerHint');
  const text = `${numberedQuestion(truncateText(question.text.trim(), TELEGRAM_RESULT_MAX), question.choices)}\n\n${hint}`;
  if (text.length > TELEGRAM_MSG_LIMIT) {
    mctx.onLog(`[telegram] a ${text.length}-character question does not fit one message — withdrawn`);
    return false;
  }
  try {
    const sent = await bot.api.sendMessage(target.chatId, text, {
      reply_parameters: target.requestMessageId ? { message_id: target.requestMessageId, allow_sending_without_reply: true } : undefined,
      link_preview_options: { is_disabled: true },
    });
    mctx.onAgentAskShown?.(target, { messageId: sent.message_id, numbered: true });
  } catch (err: unknown) {
    mctx.onLog(`[telegram] failed to send a question: ${getErrorMessage(err)}`);
    return false;
  }
  await deleteQueuedMessage(mctx, target);
  return true;
}

async function sendVerbatimReply(
  mctx: TelegramMessagingContext,
  target: TelegramReplyTarget,
  result: BotBuiltinRunResult,
): Promise<boolean> {
  const bot = mctx.getBot();
  if (!bot || !mctx.isPollerActive()) return false;
  const message = telegramVerbatimMessage(result.text);
  if (message.text.length > TELEGRAM_MSG_LIMIT) {
    mctx.onLog(`[telegram] a ${message.text.length}-character question does not fit one message — withdrawn`);
    return false;
  }
  try {
    const sent = await bot.api.sendMessage(target.chatId, message.text, {
      ...(message.entities.length > 0 ? { entities: message.entities } : {}),
      ...quoteOf(target.requestMessageId),
      link_preview_options: { is_disabled: true },
    });
    if (result.awaitingAnswer) mctx.onAgentAskShown?.(target, { messageId: sent.message_id, numbered: true });
  } catch (err: unknown) {
    mctx.onLog(`[telegram] failed to send a question: ${getErrorMessage(err)}`);
    return false;
  }
  await deleteQueuedMessage(mctx, target);
  return true;
}

async function sendCompactReply(
  mctx: TelegramMessagingContext,
  target: TelegramReplyTarget,
  response: string,
  lastMarkup?: TelegramInlineKeyboard,
): Promise<void> {
  const s = mctx.getStrings();
  const emptyBody = `<i>${escapeTelegramHtml(t(s, 'telegram.msg.emptyResponse'))}</i>`;
  const chunks = telegramCompactChunks(response, COMPACT_CHUNK_CHARS, COMPACT_MAX_MESSAGES);
  if (chunks.length === 0) {
    await safeSendMessage(mctx, target.chatId, emptyBody, target.requestMessageId, lastMarkup);
    return;
  }
  for (const [index, chunk] of chunks.entries()) {
    const body = renderCompactChunk(chunk) || emptyBody;
    const last = index === chunks.length - 1;
    await safeSendMessage(mctx, target.chatId, body, index === 0 ? target.requestMessageId : undefined, last ? lastMarkup : undefined);
  }
}

export async function sendTaskError(
  mctx: TelegramMessagingContext,
  target: TelegramReplyTarget,
  payload: { providerLabel: string; message: string },
): Promise<void> {
  if (!mctx.getBot() || !mctx.isPollerActive()) return;
  await safeSendMessage(mctx, target.chatId, escapeTelegramHtml(taskErrorText(mctx, target, payload)), target.requestMessageId);
  await deleteQueuedMessage(mctx, target);
}

function taskErrorText(
  mctx: TelegramMessagingContext,
  target: TelegramReplyTarget,
  payload: { providerLabel: string; message: string },
): string {
  const s = mctx.getStrings();
  const failed = t(s, 'telegram.msg.failed', { command: commandLabel(s, target.command), provider: payload.providerLabel });
  return truncateText(`${failed}\n${payload.message || t(s, 'telegram.msg.unknownError')}`, TELEGRAM_MSG_LIMIT - 32);
}

export async function sendQuestionLost(mctx: TelegramMessagingContext, target: TelegramReplyTarget, providerLabel: string): Promise<void> {
  const bot = mctx.getBot();
  if (!bot || !mctx.isPollerActive()) return;
  const payload = { providerLabel, message: t(mctx.getStrings(), 'bot.builtin.failed') };
  if (target.queuedMessageId) {
    try {
      await bot.api.editMessageText(target.chatId, target.queuedMessageId, taskErrorText(mctx, target, payload));
      return;
    } catch (err: unknown) {
      mctx.onLog(`[telegram] could not turn "queued" into why no answer came: ${getErrorMessage(err)}`);
    }
  }
  await sendTaskError(mctx, target, payload);
}

async function deleteQueuedMessage(
  mctx: TelegramMessagingContext,
  target: TelegramReplyTarget,
): Promise<void> {
  const bot = mctx.getBot();
  if (!bot || !target.queuedMessageId) return;
  try {
    await bot.api.deleteMessage(target.chatId, target.queuedMessageId);
  } catch (err: unknown) {
    mctx.onLog(`[telegram] failed to delete queued message: ${getErrorMessage(err)}`);
  }
}
