import type { FlowDefinition } from '../types';
import type { StickerIds } from '../linkSites/ids';
import { BOT_MODEL, CHAT_MODEL, END_IF, REPLY, chatFlowOf, flowOf, stepsOf } from './steps';

export function stickerMenuChatFlow(ids: StickerIds, name: string): FlowDefinition {
  return chatFlowOf(ids.desktopMenu, name, stepsOf(ids.desktopMenu, [
    ['sticker_store', { input: '{{input}}', folder: '', cover: 'true', provider: CHAT_MODEL }, 'pack'],
  ]));
}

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
