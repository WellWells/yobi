import type { FlowButton } from '../../../shared/types';
import { resolveSafeLocalAttachment } from '../../attachmentGuard';
import { imageMime } from '../../botChat/imageDelivery';
import { sendLog } from '../../helpers';
import type { FlowExecutorDeps } from '../types';
import { FlowUserError, isPartlyDelivered, markPartlyDelivered } from '../userError';
import { getLangCache, t } from '../../i18n';
import { parseFlowButtons, withButtonImages } from '../../../shared/ytdl';
import { LINE_ACTION_TEXT_MAX, LINE_CAROUSEL_MAX, type LineCarouselItem } from '../../line/pickCarousel';
import { isLineSendableImage, isLineSendableVideo, lineMenuFits, type LineMenuButton } from '../../line/flowMenu';
import { lineTextAbove } from '../../line/format';
import { isBuiltinFlowId } from '../../../shared/builtinFlows';
import { lines, attachmentAllowlist, nothingToSend } from './botStepAttachments';
import { sendToEach } from './botSenders';

interface LineChoices {
  cards: LineCarouselItem[];
  message: string;
  fallback: string;
  menu: LineMenuButton[];
}

export function lineChoices(message: string, config: Record<string, string>): LineChoices {
  const items = withButtonImages(parseFlowButtons(config.buttons ?? ''), config.buttonImages);
  const command = (config.__botCommand ?? '').trim();
  if (items.length === 0 || !command) return { cards: [], message, fallback: message, menu: [] };
  const builtin = isBuiltinFlowId((config.__flowId ?? '').trim());
  const lineOf = (b: FlowButton): string => (builtin ? b.input : `/${command} ${b.input}`);
  const carded = items
    .filter((b) => b.image && isLineSendableImage(b.image) && lineOf(b).length <= LINE_ACTION_TEXT_MAX)
    .slice(0, LINE_CAROUSEL_MAX);
  const withHints = (choices: readonly FlowButton[]): string => {
    if (choices.length === 0) return message;
    const lines = choices.map((b) => t(getLangCache(), 'flow.bot.buttonHint', { label: b.label, command: lineOf(b) }));
    return lineTextAbove(message, lines.join('\n'));
  };
  const rest = items.filter((b) => !carded.includes(b));
  return {
    cards: carded.map((b) => ({ label: b.label, image: b.image ?? '', text: lineOf(b) })),
    message: withHints(rest),
    fallback: withHints(items),
    menu: rest.map((b) => ({ label: b.label, line: lineOf(b), ...(b.rowStart ? { rowStart: true } : {}) })),
  };
}

interface BotSendParts {
  message: string;
  cards?: LineCarouselItem[];
  cardsFallback?: string;
  cardsAltText?: string;
  menu?: LineMenuButton[];
  menuText?: string;
  attachmentType?: string;
  explicitAttachment: string;
  preview: string;
  legacyMagicPath: string;
  legacyMagicCaption: string;
  rawTargets: string[];
  originalChatIdsTemplate: string;
  everyone: boolean;
}

async function sendLineText(deps: FlowExecutorDeps, userId: string, text: string): Promise<void> {
  if (!deps.sendLineMessage) throw new Error('LINE bot is not configured in FlowExecutorDeps');
  await deps.sendLineMessage(userId, text);
  sendLog(`📤 [Bot] Sent to LINE user ${userId}`);
}

async function sendLineMediaList(
  deps: FlowExecutorDeps,
  userId: string,
  items: string[],
  previews: string[],
  caption: string,
  signal: AbortSignal | undefined,
): Promise<string> {
  const links: string[] = [];
  let sent = 0;
  for (const [index, item] of items.entries()) {
    const preview = previews[index] ?? '';
    if (isLineSendableImage(item)) {
      if (await sendLineImage(deps, userId, item, signal)) sent++;
      else links.push(item);
    } else if (isLineSendableVideo(item, preview)) {
      if (!deps.sendLineVideo) throw new Error('sendLineVideo not configured in FlowExecutorDeps');
      await deps.sendLineVideo(userId, item, preview);
      sent++;
    } else if (/^https?:\/\//i.test(item)) {
      links.push(item);
    } else {
      sendLog(`⚠️ [Bot] LINE cannot deliver the local file ${item} — skipped`);
    }
  }
  if (sent > 0) sendLog(`📤 [Bot] Sent ${sent} image(s)/video(s) to LINE user ${userId}`);
  const text = [caption, ...links].filter(Boolean).join('\n');
  if (text) await sendLineText(deps, userId, text);
  if (sent === 0 && !text) {
    throw new FlowUserError(
      'flow.error.lineAttachmentUndeliverable',
      { file: items[0].split(/[\\/]/).pop() || items[0] },
      `LINE cannot send the local file ${items[0]} and the step has no message, so nothing was sent`,
    );
  }
  return items.join('\n');
}

async function sendLineCards(deps: FlowExecutorDeps, userId: string, parts: BotSendParts): Promise<boolean> {
  const cards = parts.cards ?? [];
  if (cards.length === 0 || !deps.sendLineCarousel) return false;
  const altText = (parts.cardsAltText ?? '').split('\n').map((line) => line.trim()).filter(Boolean).join(' ');
  try {
    await deps.sendLineCarousel(userId, cards, altText);
    sendLog(`📤 [Bot] Sent ${cards.length} choices as cards to LINE user ${userId}`);
    return true;
  } catch (err: unknown) {
    sendLog(`⚠️ [Bot] LINE cards not sent (${err instanceof Error ? err.message : String(err)}) — every choice goes in the text`);
    return false;
  }
}

async function sendLineMenu(deps: FlowExecutorDeps, userId: string, parts: BotSendParts): Promise<boolean> {
  const buttons = parts.menu ?? [];
  const text = (parts.menuText ?? '').trim();
  const image = parts.explicitAttachment;
  if (!deps.sendLineMenu || parts.attachmentType !== 'photo' || (parts.cards?.length ?? 0) > 0) return false;
  if (image.includes('\n') || !lineMenuFits(text, buttons)) return false;
  const altText = text.split('\n').map((line) => line.trim()).filter(Boolean).join(' ');
  const menu = { ...(isLineSendableImage(image) ? { image } : {}), text, buttons, altText };
  try {
    await deps.sendLineMenu(userId, menu);
    sendLog(`📤 [Bot] Sent ${buttons.length} choices as a menu card to LINE user ${userId}`);
    return true;
  } catch (err: unknown) {
    sendLog(`⚠️ [Bot] LINE menu card not sent (${err instanceof Error ? err.message : String(err)}) — the choices go in the text`);
    return false;
  }
}

async function relayLinePictures(
  deps: FlowExecutorDeps,
  config: Record<string, string>,
  userId: string,
  items: readonly string[],
  signal: AbortSignal | undefined,
): Promise<{ relayed: readonly string[]; failure?: Error; refused?: Error }> {
  const pictures = items.filter((item) => !/^https?:\/\//i.test(item) && imageMime(item));
  const relay = deps.sendImageRelay;
  if (pictures.length === 0 || !relay || !deps.imageRelayId?.(userId)) return { relayed: [] };
  const allowlist = attachmentAllowlist(config);
  const files = await Promise.all(pictures.map((item) => resolveSafeLocalAttachment(item, allowlist)));
  try {
    await relay(userId, files, config.imageCompression, signal);
    return { relayed: pictures };
  } catch (err: unknown) {
    signal?.throwIfAborted();
    const error = err instanceof Error ? err : new Error(String(err));
    sendLog(`⚠️ [Bot] LINE picture files not sent: ${error.message}`);
    return isPartlyDelivered(error) ? { relayed: pictures, failure: error } : { relayed: [], refused: error };
  }
}

async function sendLineImage(deps: FlowExecutorDeps, userId: string, image: string, signal: AbortSignal | undefined): Promise<boolean> {
  if (!deps.sendLineImage) throw new Error('sendLineImage not configured in FlowExecutorDeps');
  try {
    await deps.sendLineImage(userId, image);
    sendLog(`📤 [Bot] Sent image to LINE user ${userId}: ${image}`);
    return true;
  } catch (err: unknown) {
    signal?.throwIfAborted();
    sendLog(`⚠️ [Bot] LINE picture not sent (${err instanceof Error ? err.message : String(err)}) — its link goes in the text`);
    return false;
  }
}

interface PictureTally {
  refused?: Error;
}

async function sendLineStep(
  deps: FlowExecutorDeps,
  config: Record<string, string>,
  signal: AbortSignal | undefined,
  parts: BotSendParts,
  userId: string,
  pictures: PictureTally,
): Promise<string> {
  const { explicitAttachment, legacyMagicPath, legacyMagicCaption } = parts;
  if (await sendLineMenu(deps, userId, parts)) return explicitAttachment || (parts.menuText ?? '');

  const cardsSent = await sendLineCards(deps, userId, parts);
  const message = cardsSent ? parts.message : parts.cardsFallback ?? parts.message;

  const whole = explicitAttachment || legacyMagicPath;
  const caption = (explicitAttachment ? message : legacyMagicCaption).trim();
  const every = lines(whole).filter(Boolean);
  const { relayed, failure, refused } = await relayLinePictures(deps, config, userId, every, signal);
  pictures.refused ??= refused;
  if (failure) {
    const links = every.filter((item) => !relayed.includes(item) && /^https?:\/\//i.test(item));
    const words = [caption, ...links].filter(Boolean).join('\n');
    if (words) await sendLineText(deps, userId, words);
    throw failure;
  }
  const left = every.map((item, index) => ({ item, preview: lines(parts.preview)[index] ?? '' })).filter(({ item }) => !relayed.includes(item));
  if (relayed.length > 0 && left.length === 0) {
    if (caption) await sendLineText(deps, userId, caption);
    return whole;
  }
  const attachment = relayed.length > 0 ? left.map(({ item }) => item).join('\n') : whole;
  const items = left.map(({ item }) => item);
  const previews = left.map(({ preview }) => preview);

  if (items.length > 1 || (items.length === 1 && isLineSendableVideo(items[0], previews[0] ?? ''))) {
    return sendLineMediaList(deps, userId, items, previews, caption, signal);
  }

  if (attachment && isLineSendableImage(attachment)) {
    const text = await sendLineImage(deps, userId, attachment, signal) ? caption : [caption, attachment].filter(Boolean).join('\n');
    if (text) await sendLineText(deps, userId, text);
    return attachment;
  }

  if (attachment) {
    if (/^https?:\/\//i.test(attachment) && !caption) {
      sendLog(`⚠️ [Bot] LINE can only push https .jpg/.png as images (${attachment}) — sending the link as text`);
      await sendLineText(deps, userId, attachment);
      return attachment;
    }
    if (!caption) {
      throw new FlowUserError(
        'flow.error.lineAttachmentUndeliverable',
        { file: attachment.split(/[\\/]/).pop() || attachment },
        `LINE cannot send the local file ${attachment} and the step has no message, so nothing was sent`,
      );
    }
    sendLog(`⚠️ [Bot] LINE cannot deliver local files or non-image URLs (${attachment}) — sending the message only`);
    await sendLineText(deps, userId, caption);
    return attachment;
  }

  if (!message.trim()) {
    if (cardsSent) return '';
    throw nothingToSend();
  }
  await sendLineText(deps, userId, message);
  return message;
}

export async function execBotLine(
  deps: FlowExecutorDeps,
  config: Record<string, string>,
  signal: AbortSignal | undefined,
  parts: BotSendParts,
): Promise<string> {
  const { explicitAttachment, legacyMagicPath, rawTargets } = parts;

  if (parts.originalChatIdsTemplate !== '' && rawTargets.length === 0 && !parts.everyone) {
    sendLog('⚠️ [Bot] LINE recipients resolved to empty (no trigger context) — skipping send');
    return explicitAttachment || parts.message || legacyMagicPath;
  }

  const recipients = rawTargets.length > 0
    ? rawTargets
    : (deps.getLinePairedUsers?.() ?? []).map((user) => user.userId);
  if (recipients.length === 0) {
    throw new FlowUserError('flow.error.noPairedUsers', { bot: 'LINE' }, 'No paired LINE users found');
  }

  let said = '';
  const pictures: PictureTally = {};
  await sendToEach(recipients, async (userId) => {
    const { posting, posted } = notingPosts(deps);
    try {
      said = await sendLineStep(posting, config, signal, parts, userId, pictures);
    } catch (err: unknown) {
      throw posted() && err instanceof Error ? markPartlyDelivered(err) : err;
    }
  }, { signal, onMaybeDelivered: deps.onMaybeDelivered });
  if (pictures.refused) throw markPartlyDelivered(pictures.refused);
  return said;
}

function notingPosts(deps: FlowExecutorDeps): { posting: FlowExecutorDeps; posted: () => boolean } {
  let posted = false;
  const noting = <A extends unknown[]>(send: ((...args: A) => Promise<void>) | undefined): ((...args: A) => Promise<void>) | undefined =>
    send && (async (...args: A) => {
      await send(...args);
      posted = true;
    });
  return {
    posting: {
      ...deps,
      sendLineMessage: noting(deps.sendLineMessage),
      sendLineImage: noting(deps.sendLineImage),
      sendLineVideo: noting(deps.sendLineVideo),
      sendLineCarousel: noting(deps.sendLineCarousel),
      sendLineMenu: noting(deps.sendLineMenu),
      sendImageRelay: noting(deps.sendImageRelay),
    },
    posted: () => posted,
  };
}
