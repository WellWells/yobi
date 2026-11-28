import { getLangCache, t } from '../../i18n';
import { setKey } from '../../stickerStore/telegramSet';
import type { SetType } from '../../stickerStore/telegramSet';
import { mdLinkDestination, mdLinkLabel } from '../../../shared/citations';
import { picksFor, stickerPickInput } from '../../../shared/stickerStore';
import type { ChosenStickerPick } from '../../../shared/stickerStore';
import type { StickerProductKind } from '../../../shared/linkSites/types';
import type { FlowButton } from '../../../shared/types';
import { formatButtonLinks, formatFlowButtons } from '../../../shared/ytdl';
import { envelope, setSourceOf } from './stickerStoreFacts';
import type { Facts, StickerStoreIo } from './stickerStoreFacts';

/*
 * The answer to a shop link alone: the product's facts and a button for each thing it can be made
 * into. Every shop's menu is this one; only the buttons' names follow what the product is.
 */

/** Each product's buttons, named for what it is ("download the emoji", not "the pack"). */
const BUTTON_LABEL: Readonly<Record<StickerProductKind, Partial<Record<ChosenStickerPick, string>>>> = {
  sticker: { zip: 'flow.stickerStore.menu.zip', telegram: 'flow.stickerStore.menu.make' },
  emoji: { zip: 'flow.stickerStore.menu.emojiZip', telegram: 'flow.stickerStore.menu.make', emoji: 'flow.stickerStore.menu.makeEmoji' },
  theme: { zip: 'flow.stickerStore.menu.themeZip' },
  emoticon: { zip: 'flow.stickerStore.menu.emoticonZip', telegram: 'flow.stickerStore.menu.make', emoji: 'flow.stickerStore.menu.makeEmoji' },
};

/** The Telegram set each pick makes, and the button that adds it once it is made. */
const SET_OF: Partial<Record<ChosenStickerPick, { type: SetType; addLabel: string }>> = {
  telegram: { type: 'regular', addLabel: 'flow.stickerStore.menu.add' },
  emoji: { type: 'custom_emoji', addLabel: 'flow.stickerStore.menu.addEmoji' },
};

/** The "add" link of the set already made under the bot from this key and type, or null. */
export type MadeSetLink = (key: string, type: SetType) => Promise<string | null>;

/*
 * A custom emoji set is offered only for a product made of emoji (a LINE emoji pack, a Kakao mini
 * emoticon pack) and only to a Telegram account with Premium: without it the set can be neither
 * added nor used, so everyone else is offered the regular sticker set alone. Only the Telegram bot
 * tells the step (`__triggerPremium`); anywhere else the menu has two choices.
 *
 * On Telegram a set already made is not offered to be made again: its button adds it (an address
 * the bot step opens, `buttonLinks`), so nobody presses "make" only to be told it exists. The
 * button keeps the pick as its input, for a chat that cannot open addresses.
 */
async function menuButtons(facts: Facts, config: Record<string, string>, madeLink: MadeSetLink): Promise<{ buttons: string; buttonLinks: string }> {
  const strings = getLangCache();
  const picks = [...picksFor(facts.kind)].filter((pick) => pick !== 'emoji' || (facts.emojiMenu && config.__triggerPremium === '1'));
  const pack = config.__triggerPlatform === 'telegram' ? setSourceOf(facts) : null;
  const buttons = await Promise.all(picks.map(async (pick): Promise<FlowButton> => {
    const input = stickerPickInput(facts.url, pick);
    const set = SET_OF[pick];
    const url = pack && set ? await madeLink(setKey(pack.source, pack.id, set.type), set.type) : null;
    if (url && set) return { label: t(strings, set.addLabel), input, url };
    // `picksFor` offers a product only the picks it has a label for.
    return { label: t(strings, BUTTON_LABEL[facts.kind][pick] ?? ''), input };
  }));
  return { buttons: formatFlowButtons(buttons), buttonLinks: formatButtonLinks(buttons) };
}

/**
 * The product's facts, one labelled line each where there is something to say: its name (a link to
 * its shop page, with the price beside it), author, description, and a theme's version line. The
 * name is plain where links are written out in full (LINE), and the person pasted the link anyway.
 */
function factLines(facts: Facts, linked: boolean): string {
  const strings = getLangCache();
  const { description, period, price } = facts;
  const label = mdLinkLabel(facts.title);
  const title = linked && label ? `[${label}](${mdLinkDestination(facts.url)})` : facts.title;
  return [
    t(strings, price ? 'flow.stickerStore.menu.namePrice' : 'flow.stickerStore.menu.name', { title, price }),
    facts.author ? t(strings, 'flow.stickerStore.menu.author', { author: facts.author }) : '',
    description ? t(strings, 'flow.stickerStore.menu.description', { description }) : '',
    period ? t(strings, 'flow.stickerStore.menu.version', { version: period }) : '',
  ].filter(Boolean).join('\n');
}

/** Every theme preview kept as a file for a Telegram album; "" unless all of them were. */
async function keptPreviews(facts: Facts, io: StickerStoreIo): Promise<string> {
  const kept = await Promise.all(facts.previews.map((url, index) => io.keep('linetheme', `${facts.id}-${index + 1}`, url).catch(() => '')));
  return kept.length > 0 && kept.every(Boolean) ? kept.join('\n') : '';
}

export async function menu(facts: Facts, config: Record<string, string>, io: StickerStoreIo, madeLink: MadeSetLink): Promise<string> {
  const platform = config.__triggerPlatform ?? '';
  const text = factLines(facts, true);
  // A link pasted alone in a Telegram chat: the answer takes its message's place, so it carries
  // the link — the shop's own form of it, behind the name.
  const replaceLink = platform === 'telegram';
  const botText = platform === 'line' || platform === 'lineSelf' ? factLines(facts, false) : text;
  // A theme is shown by its previews: on Telegram all of them as one album, elsewhere the first.
  const theme = facts.kind === 'theme';
  const menuImages = theme && replaceLink ? await keptPreviews(facts, io) : '';
  const prefix = theme ? 'linetheme' : facts.site;
  const cover = config.cover === 'true' && facts.image ? await io.keep(prefix, theme ? `${facts.id}-1` : facts.id, facts.image).catch(() => '') : '';
  return envelope(facts, '', {
    output: text,
    chatMedia: cover,
    menuImage: facts.image,
    menuImages,
    botText,
    replaceLink: replaceLink ? '1' : '',
    ...await menuButtons(facts, config, madeLink),
    summary: text,
  });
}
