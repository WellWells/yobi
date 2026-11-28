import type { FlowDefinition } from '../types';
import type { StickerIds } from '../linkSites/ids';
import { BOT_MODEL, CHAT_MODEL, END_IF, REPLY, chatFlowOf, flowOf, stepsOf } from './steps';

/**
 * The desktop chat's LINE store menu, answered in the conversation: the product's picture, its
 * facts and its buttons. A button runs this again with the link and its word: the zip saved in the
 * downloads folder (shown under the answer), or the link of the Telegram set made from it.
 */
export function stickerMenuChatFlow(ids: StickerIds, name: string): FlowDefinition {
  return chatFlowOf(ids.desktopMenu, name, stepsOf(ids.desktopMenu, [
    ['sticker_store', { input: '{{input}}', folder: '', cover: 'true', provider: CHAT_MODEL }, 'pack'],
  ]));
}

/**
 * A product link alone: its picture, its facts and its buttons. A button runs this again with the
 * link and its word. "zip" sends the file as a document (on a chat that takes none, it stays on
 * this computer and the answer says so); "sticker" and "emoji" answer with the link of the set,
 * which Telegram shows as the set itself. A set already made is offered as a button that adds it
 * (`buttonLinks`, Telegram only). A theme on Telegram is shown by its previews, as one album
 * (`menuImages`, kept as files: an album is sent of local files only) and its facts with the
 * buttons right under it — an album carries no buttons; anywhere else, and when they could not
 * all be kept, by one picture.
 */
export function stickerMenuFlow(ids: StickerIds, name: string): FlowDefinition {
  return flowOf(ids.menu, name, ids.cmdMenu, stepsOf(ids.menu, [
    ['sticker_store', { input: '{{input}}', folder: '', provider: BOT_MODEL }, 'pack'],
    ['if', { left: '{{pack.pick}}', operator: 'is_empty', right: '' }],
    ['if', { left: '{{pack.menuImages}}', operator: 'is_empty', right: '' }],
    ['bot', {
      ...REPLY, message: '{{pack.botText}}', attachment: '{{pack.menuImage}}', attachmentType: 'photo', buttons: '{{pack.buttons}}',
      buttonLinks: '{{pack.buttonLinks}}', replaceTrigger: '{{pack.replaceLink}}',
    }, 'bot_menu'],
    END_IF,
    ['if', { left: '{{pack.menuImages}}', operator: 'not_equals', right: '' }],
    ['bot', {
      ...REPLY, message: '{{pack.botText}}', attachment: '{{pack.menuImages}}', attachmentType: 'auto', buttons: '{{pack.buttons}}',
      buttonLinks: '{{pack.buttonLinks}}', albumText: 'after', replaceTrigger: '{{pack.replaceLink}}',
    }, 'bot_previews'],
    END_IF,
    END_IF,
    ['if', { left: '{{pack.pick}}', operator: 'equals', right: 'zip' }],
    ['if', { left: '{{pack.savedLocally}}', operator: 'equals', right: '1' }],
    ['bot', { ...REPLY, message: '{{pack.summary}}' }, 'bot_saved'],
    END_IF,
    ['if', { left: '{{pack.savedLocally}}', operator: 'not_equals', right: '1' }],
    ['bot', { ...REPLY, message: '{{pack.title}}', attachment: '{{pack.file}}', attachmentType: 'document' }, 'bot_zip'],
    END_IF,
    END_IF,
    ['if', { left: '{{pack.pick}}', operator: 'equals', right: 'telegram' }],
    ['bot', { ...REPLY, message: '{{pack.summary}}' }, 'bot_set'],
    END_IF,
    ['if', { left: '{{pack.pick}}', operator: 'equals', right: 'emoji' }],
    ['bot', { ...REPLY, message: '{{pack.summary}}' }, 'bot_emoji'],
    END_IF,
  ]));
}
