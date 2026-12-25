import { InputFile } from 'grammy';
import { BotImageCommands, isBotImageRequest, type ImageSource } from '../botChat/imageCommands';
import { acceptsImage } from '../botChat/imageAttachments';
import { telegramCallbackData } from './callbackRouter';
import type { Message, PhotoSize } from 'grammy/types';
import { t } from '../i18n';
import { inlineBudgetFor, truncateByMeasure } from '../chat/conversationContext';
import {
  asksForAFile,
  isRecording,
  providerAttachmentCapacity,
  resolveAttachmentPlan,
  uploadTargetFor,
  wantsConversion,
  type AttachmentPlan,
  type AttachmentRejectReason,
  type TelegramMediaKind,
} from './attachmentPlan';
import { deleteTempAttachments, downloadTelegramFile, readTextAttachment } from './fileDownload';
import { accessOf, admitPaced, extractBotMention, groupRequest, runAgentOnMedia, sayQueued, telegramSent, type TelegramCommandOptions, type TelegramContext } from './commandHandlers';
import { sayInstead, sayLine, type Begun } from './agentRuns';
import { handleSpokenWords } from './typedMessages';
import { inTurn, takePlace, workKeyOf } from './requestTurns';
import { beginBotWork, mayStillSendMedia, type BotWork } from '../botChat/botWork';
import { getErrorMessage } from './errors';
import { forwardedFromOf, readReplyContext } from './replyContext';
import { localizeStepError } from '../flow/userError';
import { firstPart, quotedRecording } from '../recordings/recordingText';
import { normalizeMime } from '../../shared/attachmentFormats';
import { fenceUntrusted } from '../../shared/promptFencing';
import { UPLOAD_CAPABLE_PROVIDER_LABELS } from '../../shared/types';
import type { AgentReplyContext } from '../../shared/types';

const ALBUM_DEBOUNCE_MS = 1_500;
const LATE_ALBUM_MS = 60_000;
const MAX_ALBUM_ITEMS = 10;

interface MediaItem {
  kind: TelegramMediaKind;
  fileId: string;
  mimeType?: string;
  fileName?: string;
  sizeBytes?: number;
}

const REJECT_KEYS: Record<AttachmentRejectReason, string> = {
  'too-large': 'telegram.media.reject.tooLarge',
  'audio-unsupported': 'telegram.media.reject.audio',
  'video-unsupported': 'telegram.media.reject.video',
  'format-unsupported': 'telegram.media.reject.format',
  'provider-cannot-upload': 'telegram.media.reject.providerCannotUpload',
  'context-full': 'telegram.media.reject.contextFull',
};

const AGENT_DOCUMENT_EXT = /\.(?:docx|xlsx|pptx|doc|xls|ppt|odt|ods|odp|rtf)$/i;

export function mediaGoesToAgent(caption: string, items: readonly { kind: TelegramMediaKind; fileName?: string }[]): boolean {
  if (asksForAFile(caption)) return true;
  return items.some((item) => item.kind === 'document' && AGENT_DOCUMENT_EXT.test(item.fileName ?? ''));
}

export function largestPhoto(sizes: readonly PhotoSize[]): PhotoSize | null {
  let best: PhotoSize | null = null;
  for (const size of sizes) {
    if (!best || size.width * size.height > best.width * best.height) best = size;
  }
  return best;
}

export function extractMediaItem(msg: Message): MediaItem | null {
  if (!msg.document && msg.photo && msg.photo.length > 0) {
    const best = largestPhoto(msg.photo);
    if (!best) return null;
    return { kind: 'photo', fileId: best.file_id, mimeType: 'image/jpeg', sizeBytes: best.file_size };
  }
  const video = msg.video ?? msg.video_note;
  if (video) {
    return {
      kind: 'video',
      fileId: video.file_id,
      mimeType: 'mime_type' in video ? video.mime_type : 'video/mp4',
      ...('file_name' in video && video.file_name ? { fileName: video.file_name } : {}),
      sizeBytes: video.file_size,
    };
  }
  if (msg.voice) {
    return {
      kind: 'voice',
      fileId: msg.voice.file_id,
      mimeType: msg.voice.mime_type,
      sizeBytes: msg.voice.file_size,
    };
  }
  if (msg.audio) {
    return {
      kind: 'audio',
      fileId: msg.audio.file_id,
      mimeType: msg.audio.mime_type,
      fileName: msg.audio.file_name,
      sizeBytes: msg.audio.file_size,
    };
  }
  if (msg.document) {
    return {
      kind: 'document',
      fileId: msg.document.file_id,
      mimeType: msg.document.mime_type,
      fileName: msg.document.file_name,
      sizeBytes: msg.document.file_size,
    };
  }
  return null;
}

export function safeLabel(fileName: string | undefined): string {
  const flattened = (fileName ?? '')
    .replace(/[\u0000-\u001F\u007F<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!flattened) return 'file';
  return flattened.length > 80 ? `${flattened.slice(0, 80)}\u2026` : flattened;
}

const DOCUMENT_EXT_BY_MIME: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'application/pdf': 'pdf',
};

const MEDIA_EXT_BY_MIME: Readonly<Record<string, string>> = {
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'video/x-matroska': 'mkv',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/ogg': 'ogg',
  'audio/opus': 'opus',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/flac': 'flac',
  'audio/x-flac': 'flac',
  'audio/amr': 'amr',
  'audio/x-ms-wma': 'wma',
};

export function fallbackExtFor(item: Pick<MediaItem, 'kind' | 'mimeType'>, route: Exclude<AttachmentPlan['route'], 'reject'>): string {
  if (route === 'inline') return 'txt';
  if (route === 'tools' || route === 'transcribe') {
    if (item.kind === 'voice') return 'ogg';
    return MEDIA_EXT_BY_MIME[normalizeMime(item.mimeType)] ?? (item.kind === 'video' ? 'mp4' : 'm4a');
  }
  if (item.kind === 'photo') return 'jpg';
  return DOCUMENT_EXT_BY_MIME[(item.mimeType ?? '').toLowerCase()] ?? 'bin';
}

export interface MediaGate {
  allowed: boolean;
  addressed: boolean;
  prompt: string;
}

export function mediaGate(ctx: TelegramContext, options: TelegramCommandOptions): MediaGate {
  const caption = ctx.msg?.caption ?? '';
  return addressedGate(ctx, options, caption, ctx.msg?.caption_entities, () => {
    if (caption) options.onLog(`[telegram] group media from unpaired user ${ctx.from?.id} — ignored`);
  });
}

function addressedGate(
  ctx: TelegramContext,
  options: TelegramCommandOptions,
  text: string,
  entities: Parameters<typeof extractBotMention>[1],
  onUnpairedInGroup: () => void,
): MediaGate {
  const deny: MediaGate = { allowed: false, addressed: false, prompt: '' };
  const chat = ctx.chat;
  const from = ctx.from;
  if (!chat || !from) return deny;

  if (chat.type === 'private') {
    if (!options.isPairedUser(from.id)) return deny;
    return { allowed: true, addressed: true, prompt: text.trim() };
  }
  if (chat.type !== 'group' && chat.type !== 'supergroup') return deny;
  if (!options.allowGroupCommands()) return deny;
  if (!options.isPairedUser(from.id)) {
    onUnpairedInGroup();
    return deny;
  }

  const target = /^[/／](image|resize|convert|compress)@(\w+)(?=\s|$)/i.exec(text);
  if (target && target[2].toLowerCase() === options.getBotUsername?.().toLowerCase()) {
    return { allowed: true, addressed: true, prompt: text.replace(`@${target[2]}`, '') };
  }
  const match = groupRequest(text, entities, options.getBotUsername?.() ?? '');
  return { allowed: true, addressed: match.mentioned, prompt: match.mentioned ? match.prompt.trim() : '' };
}

export function captionLooksLikeCommand(caption: string): boolean {
  return /^\/[a-z0-9_]{1,32}(@\S+)?(\s|$)/i.test(caption.trim());
}

interface SentMedia {
  items: readonly MediaItem[];
  caption: string;
  from?: string;
  sentWith?: string;
}

function isSpoken({ items, caption, from }: SentMedia): boolean {
  return items.length === 1 && items[0].kind === 'voice' && !caption && from === undefined;
}

function defaultPromptFor(items: readonly MediaItem[], strings: Record<string, string>): string {
  if (items.every((item) => item.kind === 'photo')) return t(strings, 'telegram.media.defaultPrompt.image');
  if (items.every(isRecording)) return t(strings, 'telegram.media.defaultPrompt.recording');
  return t(strings, 'telegram.media.defaultPrompt.document');
}

interface BatchPlan {
  items: Array<{ item: MediaItem; plan: AttachmentPlan }>;
  overflow: number;
  uploadUrl: string;
  viaFallback: boolean;
}

function planBatch({ items, caption }: SentMedia, options: TelegramCommandOptions): BatchPlan {
  const own = options.getEffectiveTargetUrl?.() ?? options.getLlmDirect().targetUrl;
  const fallbackUrl = options.getUploadFallbackUrl?.() ?? '';
  const capped = items.slice(0, MAX_ALBUM_ITEMS);
  const uploadUrl = uploadTargetFor(capped, own, fallbackUrl);
  const runs = Boolean(options.onBuiltinCommand);
  const hears = runs && Boolean(options.transcribe && fallbackUrl);
  return {
    items: capped.map((item) => ({
      item,
      plan: resolveAttachmentPlan(item, uploadUrl, { forTools: runs && wantsConversion(caption, item), hears }),
    })),
    overflow: items.length - capped.length,
    uploadUrl,
    viaFallback: uploadUrl !== own,
  };
}

interface PreparedBatch {
  got: MediaItem[];
  attachments: string[];
  uploads: number;
  inlineBlocks: string[];
  said: string[];
  rejections: AttachmentRejectReason[];
  failures: number;
  unheard?: unknown;
  truncated: number;
}

async function prepareItems(
  { items, uploadUrl }: BatchPlan,
  ctx: TelegramContext,
  options: TelegramCommandOptions,
  signal: AbortSignal,
): Promise<PreparedBatch> {
  const out: PreparedBatch = {
    got: [], attachments: [], uploads: 0, inlineBlocks: [], said: [], rejections: [], failures: 0, truncated: 0,
  };
  const token = options.getBotToken?.() ?? '';
  const { budget, measure } = inlineBudgetFor(uploadUrl, options.getByokContextBudgetChars?.() ?? 32_000);
  let remaining = budget;
  const uploadCapacity = providerAttachmentCapacity(uploadUrl);

  for (const { item, plan } of items) {
    if (signal.aborted) break;
    if (plan.route === 'reject') {
      out.rejections.push(plan.reason);
      continue;
    }
    if (plan.route === 'upload' && out.uploads >= uploadCapacity) {
      out.failures += 1;
      continue;
    }
    if (!token) {
      out.failures += 1;
      continue;
    }

    let localPath: string;
    try {
      const file = await ctx.api.getFile(item.fileId);
      if (!file.file_path) throw new Error('Telegram returned no file_path');
      localPath = await downloadTelegramFile({
        token,
        filePath: file.file_path,
        ...(plan.route !== 'inline' && item.fileName ? { originalName: item.fileName } : {}),
        fallbackExt: fallbackExtFor(item, plan.route),
      });
    } catch (err: unknown) {
      const message = getErrorMessage(err);
      if (/too big/i.test(message)) {
        out.rejections.push('too-large');
      } else {
        options.onLog(`[telegram] media download failed: ${message}`);
        out.failures += 1;
      }
      continue;
    }

    if (plan.route === 'upload' || plan.route === 'tools') {
      if (plan.route === 'upload') out.uploads += 1;
      out.attachments.push(localPath);
      out.got.push(item);
      continue;
    }

    if (plan.route === 'transcribe' && options.transcribe) {
      if (plan.keep) {
        out.attachments.push(localPath);
        out.got.push(item);
      }
      try {
        out.said.push(await options.transcribe(localPath, signal));
        if (!plan.keep) out.got.push(item);
      } catch (err: unknown) {
        if (signal.aborted) break;
        options.onLog(`[telegram] recording not written down: ${getErrorMessage(err)}`);
        out.unheard ??= err;
        if (!plan.keep) out.failures += 1;
      } finally {
        if (!plan.keep) await deleteTempAttachments([localPath]);
      }
      continue;
    }

    const text = await readTextAttachment(localPath).catch(() => null);
    await deleteTempAttachments([localPath]);
    if (text === null) {
      out.rejections.push('format-unsupported');
      continue;
    }
    const header = `name: ${safeLabel(item.fileName)}\n\n`;
    const overhead = measure(fenceUntrusted('attached_file', header));
    const body = truncateByMeasure(text, Math.max(0, remaining - overhead), measure);
    if (!body) {
      out.rejections.push('context-full');
      continue;
    }
    if (body.length < text.length) out.truncated += 1;
    const block = fenceUntrusted('attached_file', `${header}${body}`);
    remaining -= measure(block);
    out.inlineBlocks.push(block);
    out.got.push(item);
  }
  return out;
}

function whyNothing({ unheard, rejections }: PreparedBatch, strings: Record<string, string>): string {
  if (unheard !== undefined) return localizeStepError(unheard, strings);
  if (rejections.length === 0) return t(strings, 'telegram.media.reject.downloadFailed');
  return t(strings, REJECT_KEYS[rejections[0]], { providers: UPLOAD_CAPABLE_PROVIDER_LABELS });
}

function quotedWords({ from = '', sentWith = '' }: SentMedia, { said, inlineBlocks }: PreparedBatch): AgentReplyContext | undefined {
  if (said.length > 0) return { from, text: quotedRecording([...said, ...inlineBlocks], sentWith) };
  if (inlineBlocks.length === 0) return undefined;
  return { from, text: firstPart([sentWith, ...inlineBlocks].filter(Boolean).join('\n\n')) };
}

async function pacedBatch(
  ctx: TelegramContext,
  options: TelegramCommandOptions,
  sent: SentMedia,
  work: BotWork = beginBotWork(workKeyOf(ctx), mayStillSendMedia),
): Promise<void> {
  const ticket = await admitPaced(ctx, options);
  if (!ticket || work.ended()) {
    ticket?.done();
    work.finish();
    return;
  }
  if (ctx.chat && ctx.from && !isSpoken(sent)) options.onDropAgentAsk?.(ctx.chat.id, ctx.from.id);
  const plan = planBatch(sent, options);
  const place = takePlace(ctx, 'run', work.signal);
  const fetched: { ask?: () => Promise<void> } = {};
  try {
    const lineId = plan.items.some((entry) => entry.plan.route === 'transcribe')
      ? await sayLine(ctx, options, work, t(options.getStrings(), 'telegram.media.listening'))
      : undefined;
    await inTurn(ctx, 'media', work.signal, async () => {
      fetched.ask = await fetchBatch(ctx, options, work, { place, lineId }, sent, plan);
    });
    await fetched.ask?.();
  } finally {
    place.leave();
    ticket.done();
    work.finish();
  }
}

async function fetchBatch(
  ctx: TelegramContext,
  options: TelegramCommandOptions,
  work: BotWork,
  begun: Begun,
  sent: SentMedia,
  plan: BatchPlan,
): Promise<(() => Promise<void>) | undefined> {
  const strings = options.getStrings();
  const from = ctx.from;
  if (!ctx.chat || !from) return undefined;

  const { uploadUrl, viaFallback } = plan;
  if (viaFallback) options.onLog('[telegram] the bot model takes no uploads — this media goes to the fallback model');
  const batch = await prepareItems(plan, ctx, options, work.signal);
  const { attachments, inlineBlocks, said, got } = batch;
  if (work.ended()) {
    await deleteTempAttachments(attachments);
    return undefined;
  }

  if (got.length === 0) {
    await sayInstead(ctx, begun.lineId, whyNothing(batch, strings));
    return undefined;
  }
  if (isSpoken(sent)) return () => handleSpokenWords(ctx, options, firstPart(said[0]), work, begun);

  const skipped = batch.rejections.length + batch.failures + plan.overflow;
  if (skipped > 0) {
    await ctx.reply(t(strings, 'telegram.media.partial', { count: String(skipped) }))
      .catch(() => {});
  } else if (batch.unheard !== undefined) {
    await ctx.reply(localizeStepError(batch.unheard, strings)).catch(() => {});
  }
  if (batch.truncated > 0) {
    await ctx.reply(t(strings, 'telegram.media.truncated', { count: String(batch.truncated) }))
      .catch(() => {});
  }

  const { targetUrl } = options.getLlmDirect();
  const request = sent.caption || defaultPromptFor(got, strings);
  const forTools = attachments.length > batch.uploads;
  if (said.length > 0 || forTools
    || (options.onBuiltinCommand && inlineBlocks.length === 0 && mediaGoesToAgent(sent.caption, got))) {
    options.onLog(`[telegram] media from ${from.id} → agent run`);
    const replyTo = quotedWords(sent, batch);
    return async () => {
      try {
        await runAgentOnMedia(ctx, options, {
          input: request,
          targetUrl: viaFallback && batch.uploads > 0 ? uploadUrl : targetUrl,
          ...(attachments.length > 0 ? { attachments } : {}),
          ...(replyTo ? { replyTo } : {}),
        }, work, begun);
      } finally {
        await deleteTempAttachments(attachments);
      }
    };
  }

  const quoted = sent.sentWith
    ? [fenceUntrusted('replied_message', [sent.from ? `from: ${safeLabel(sent.from)}` : '', sent.sentWith].filter(Boolean).join('\n\n'))]
    : [];
  return () => queueMediaTask(ctx, options, work, begun, {
    prompt: [request, ...quoted, ...inlineBlocks].join('\n\n'),
    targetUrl: viaFallback ? uploadUrl : targetUrl,
    attachments,
    uploadFallback: viaFallback,
  });
}

async function queueMediaTask(
  ctx: TelegramContext,
  options: TelegramCommandOptions,
  work: BotWork,
  begun: Begun,
  params: { prompt: string; targetUrl: string; attachments: string[]; uploadFallback: boolean },
): Promise<void> {
  const strings = options.getStrings();
  const chat = ctx.chat;
  const from = ctx.from;
  if (!chat || !from) return;

  const queuedMessageId = await sayQueued(ctx, options, work, begun.lineId);
  let taken = false;
  try {
    if (work.ended()) return;
    await begun.place.start(async () => {
      let answered = (): void => {};
      const over = new Promise<void>((resolve) => { answered = resolve; });
      const queued = await options.onTaskRequest({
        work: { ...work, finish: () => { work.finish(); answered(); } },
        command: 'direct',
        prompt: params.prompt,
        targetUrl: params.targetUrl,
        ...(params.attachments.length > 0 ? { attachments: params.attachments } : {}),
        ...(params.uploadFallback ? { uploadFallback: true as const } : {}),
        replyTarget: {
          chatId: chat.id,
          userId: from.id,
          requestMessageId: ctx.msg?.message_id,
          ...(queuedMessageId !== undefined ? { queuedMessageId } : {}),
          command: 'direct',
        },
        requesterName: from.first_name,
      });
      if (!queued) return;
      taken = true;
      if (queuedMessageId !== undefined && !work.ended()) {
        await ctx.api.editMessageText(chat.id, queuedMessageId, t(strings, 'agent.progress.thinking')).catch(() => {});
      }
      await over;
    });
  } catch (err: unknown) {
    options.onLog(`[telegram] failed to queue media task: ${getErrorMessage(err)}`);
    if (work.ended()) return;
    await sayInstead(ctx, queuedMessageId, t(strings, 'telegram.cmd.queueFailed'));
  } finally {
    if (!taken) await deleteTempAttachments(params.attachments);
  }
}

export interface MediaIntake {
  handleImageText: (ctx: TelegramContext) => Promise<boolean>;
  handle: (ctx: TelegramContext) => Promise<void>;
  handleUnsupported: (ctx: TelegramContext) => Promise<void>;
  handleReply: (ctx: TelegramContext) => Promise<boolean>;
  stop: (ctx: TelegramContext) => boolean;
  dispose: () => void;
}

async function handleRepliedMedia(ctx: TelegramContext, options: TelegramCommandOptions): Promise<boolean> {
  const message = ctx.message;
  const replied = message?.reply_to_message;
  if (!message?.text || !replied || replied.forum_topic_created) return false;
  const item = extractMediaItem(replied);
  if (!item) return false;
  const gate = addressedGate(ctx, options, message.text, message.entities, () => {});
  if (!gate.allowed || !gate.addressed || gate.prompt.startsWith('/')) return false;
  if (!ctx.chat || !ctx.from || options.hasPendingAgentAsk?.(ctx.chat.id, ctx.from.id, telegramSent(message))) return false;

  const reply = readReplyContext(message, options.getBotUsername?.() ?? '');
  options.onLog(`[telegram] reply to ${item.kind} from ${ctx.from.id} → media task`);
  await pacedBatch(ctx, options, {
    items: [item],
    caption: gate.prompt,
    from: reply && !reply.self ? reply.from : '',
    sentWith: reply?.text,
  });
  return true;
}

export function createMediaIntake(options: TelegramCommandOptions): MediaIntake {
  interface PendingAlbum {
    items: MediaItem[];
    caption: string;
    work?: BotWork;
    forImages: boolean;
    ctx: TelegramContext;
    timer: ReturnType<typeof setTimeout>;
  }
  const albums = new Map<string, PendingAlbum>();
  const imageAlbums = new Map<string, string>();
  const endedAlbums = new Set<string>();
  const endAlbum = (key: string): void => {
    const waiting = albums.get(key);
    clearTimeout(waiting?.timer);
    waiting?.work?.finish();
    albums.delete(key);
    endedAlbums.add(key);
    setTimeout(() => endedAlbums.delete(key), LATE_ALBUM_MS).unref?.();
  };
  const albumWork = (ctx: TelegramContext, key: string): BotWork => {
    const work = beginBotWork(workKeyOf(ctx), mayStillSendMedia);
    work.signal.addEventListener('abort', () => endAlbum(key), { once: true });
    return work;
  };
  const images = new BotImageCommands();
  const isImage = (item: MediaItem): boolean => item.kind === 'photo'
    || (item.kind === 'document' && acceptsImage(item.fileName, item.mimeType));
  const keyOf = (ctx: TelegramContext) => JSON.stringify([ctx.chat?.id, ctx.from?.id, ctx.msg?.message_thread_id ?? 0]);

  const imageRequest = async (ctx: TelegramContext, text: string, items: MediaItem[], missing = false): Promise<void> => {
    const { chat, from, msg } = ctx;
    if (!chat || !from || !msg || !options.isPairedUser(from.id)) return;
    if (chat.type !== 'private' && !options.allowGroupCommands()) return;
    const ticket = await admitPaced(ctx, options);
    if (!ticket) return;
    options.onDropAgentAsk?.(chat.id, from.id);
    try {
      const sources: ImageSource[] = items.filter(isImage).map((item) => ({
        sizeBytes: item.sizeBytes, photo: item.kind === 'photo',
        load: async () => {
          const token = options.getBotToken?.();
          if (!token) throw new Error('Bot unavailable');
          const file = await ctx.api.getFile(item.fileId);
          if (!file.file_path) throw new Error('Telegram did not return an attachment');
          return downloadTelegramFile({ token, filePath: file.file_path, originalName: item.fileName, fallbackExt: fallbackExtFor(item, 'upload') });
        },
      }));
      await images.handle({
        key: keyOf(ctx), text, sources, missing: missing || (items.length > 0 && !sources.length),
        sentAt: msg.date ? msg.date * 1_000 : undefined,
        enabled: () => options.imageToolsEnabled?.() !== false,
        allowed: async () => options.isPairedUser(from.id) && !options.isBlocked?.(from.id)
          && (chat.type === 'private' || (options.allowGroupCommands() && !options.isGroupPending?.(chat.id)))
          && accessOf(options).mayChat(String(chat.id), String(from.id)),
        inTurn: (signal, convert) => inTurn(ctx, 'image', signal, convert),
        strings: options.getStrings(), log: options.onLog,
        send: async ({ text: body, files, buttons }) => {
          const params = {
            reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true as const },
            ...(msg.message_thread_id ? { message_thread_id: msg.message_thread_id } : {}),
            ...(buttons?.length ? { reply_markup: { inline_keyboard: buttons.map((button) => [
              { text: button.label, callback_data: telegramCallbackData('img', button.line) },
            ]) } } : {}),
          };
          if (files?.[0]) {
            await ctx.api.sendDocument(chat.id, new InputFile(files[0]), { ...params, caption: body, disable_content_type_detection: true });
          } else {
            await ctx.reply(body, params);
          }
        },
      });
    } finally {
      ticket.done();
    }
  };

  options.callbacks?.register('img', async (ctx, payload) => {
    await ctx.answerCallbackQuery().catch(() => undefined);
    if (/^\/image pick [a-f0-9]{20} (optimized|max|smaller)$/.test(payload)) await imageRequest(ctx, payload, []);
  });

  const withoutOwnName = (text: string): string => text.replace(/^([/／](?:image|compress|resize|convert))@(\w+)(?=\s|$)/i,
    (full: string, cmd: string, bot: string) => bot.toLowerCase() === options.getBotUsername?.().toLowerCase() ? cmd : full);

  const handleBatch = async (ctx: TelegramContext, items: MediaItem[], caption: string, forImages: boolean, work?: BotWork): Promise<void> => {
    const text = withoutOwnName(caption);
    const converts = isBotImageRequest(text) || (!text && forImages && items.some(isImage));
    if (!converts && !captionLooksLikeCommand(text)) {
      await pacedBatch(ctx, options, { items, caption, from: forwardedFromOf(ctx.msg, ctx.from?.id ?? 0) }, work);
      return;
    }
    work?.finish();
    if (!converts) {
      await ctx.reply(t(options.getStrings(), 'telegram.media.captionCommand'));
      return;
    }
    if (!text && !images.expects(keyOf(ctx))) {
      options.onLog('[telegram] pictures sent for an /image that was cancelled meanwhile — left alone');
      return;
    }
    await imageRequest(ctx, text, items);
  };

  const flush = (key: string): void => {
    const pending = albums.get(key);
    if (!pending) return;
    albums.delete(key);
    if (!pending.work) return;

    const { ctx } = pending;
    if (isBotImageRequest(withoutOwnName(pending.caption)) || (pending.forImages && !pending.caption)) {
      imageAlbums.set(key, pending.caption);
      setTimeout(() => imageAlbums.delete(key), LATE_ALBUM_MS).unref?.();
    }
    void handleBatch(ctx, pending.items, pending.caption, pending.forImages, pending.work)
      .catch((err: unknown) => options.onLog(`[telegram] album batch failed: ${getErrorMessage(err)}`));
  };

  return {
    handleImageText: async (ctx) => {
      const msg = ctx.message;
      if (!msg?.text || !ctx.from || !ctx.chat || !options.isPairedUser(ctx.from.id)) return false;
      const bot = options.getBotUsername?.() ?? '';
      const mention = ctx.chat.type === 'private' ? extractBotMention(msg.text, msg.entities, bot) : groupRequest(msg.text, msg.entities, bot);
      const text = mention.mentioned ? mention.prompt : msg.text.trim();
      if (text === '/new') images.clear(keyOf(ctx));
      const command = withoutOwnName(text);
      if (text === '/new' || /^[/／]image\s+cancel$/i.test(command)) {
        for (const album of imageAlbums.keys()) if (album.startsWith(`${keyOf(ctx)}:`)) imageAlbums.set(album, '');
      }
      const reply = msg.reply_to_message;
      const quoted = reply && !reply.forum_topic_created;
      const quotedMedia = quoted ? extractMediaItem(reply) : null;
      if (!isBotImageRequest(command)) return false;
      const item = quoted && reply.chat?.id === ctx.chat.id && reply.from?.id === ctx.from.id
        && (reply.message_thread_id ?? 0) === (msg.message_thread_id ?? 0) ? quotedMedia : null;
      await imageRequest(ctx, command, item ? [item] : [], Boolean(quoted && !item));
      return true;
    },
    handle: async (ctx) => {
      const msg = ctx.msg;
      if (!msg) return;
      const gate = mediaGate(ctx, options);
      if (!gate.allowed) return;

      const item = extractMediaItem(msg);
      if (!item) return;
      const groupId = msg.media_group_id;
      const forImages = !msg.caption && !isRecording(item) && images.expects(keyOf(ctx));
      const addressed = gate.addressed || forImages;

      if (!groupId) {
        if (!addressed) return;
        await handleBatch(ctx, [item], gate.prompt, forImages);
        return;
      }

      const key = `${keyOf(ctx)}:${groupId}`;
      if (endedAlbums.has(key)) return;
      const pending = albums.get(key);
      if (pending) {
        clearTimeout(pending.timer);
        pending.items.push(item);
        if (gate.addressed) {
          pending.work ??= albumWork(ctx, key);
          if (!pending.caption && gate.prompt) pending.caption = gate.prompt;
          if (isBotImageRequest(gate.prompt)) pending.caption = gate.prompt;
        }
        pending.timer = setTimeout(() => flush(key), ALBUM_DEBOUNCE_MS);
        return;
      }
      const late = imageAlbums.get(key);
      albums.set(key, {
        items: [item],
        caption: gate.prompt || (late ?? ''),
        ...(addressed || late !== undefined ? { work: albumWork(ctx, key) } : {}),
        forImages: forImages || late !== undefined,
        ctx,
        timer: setTimeout(() => flush(key), ALBUM_DEBOUNCE_MS),
      });
    },

    handleUnsupported: async (ctx) => {
      const gate = mediaGate(ctx, options);
      if (!gate.allowed || !gate.addressed) return;
      await ctx.reply(t(options.getStrings(), 'telegram.media.unsupportedType'));
    },

    handleReply: (ctx) => handleRepliedMedia(ctx, options),

    stop: (ctx) => {
      const theirs = (key: string): boolean => key.startsWith(`[${ctx.chat?.id},${ctx.from?.id},`);
      for (const key of [...albums.keys(), ...imageAlbums.keys()]) {
        if (theirs(key) && !albums.get(key)?.work) endAlbum(key);
      }
      return images.stop(theirs);
    },

    dispose: () => {
      for (const pending of albums.values()) {
        clearTimeout(pending.timer);
        pending.work?.finish();
      }
      albums.clear();
      images.clear();
    },
  };
}
