import type { ActionForm, FormEdits, FormOption, FormText } from '../../../../shared/actionForm';
import type { RecipientDirectory } from '../../../../shared/botRecipients';
import { normalizeRecipientName } from '../../../../shared/botRecipients';
import { BOT_PLATFORM_NAMES } from '../../../../shared/types';
import { SEND_PLATFORMS, chatWord, overTextMax, sendChatNamed, sendableChats } from '../../../yobiControl/yobiSend';
import type { ApprovedBotSend, SendChat, SendPlatform } from '../../../yobiControl/yobiSend';
import type { Args, DescribedRow, EditedCall, ToolContract } from '../toolContracts';
import { digest16, escapeText, str } from './lineContractParts';

let readChats: (() => Promise<RecipientDirectory>) | null = null;

export function setYobiSendChats(read: (() => Promise<RecipientDirectory>) | null): void {
  readChats = read;
}

export function chatValue(platform: SendPlatform, id: string): string {
  return `${platform}:${digest16(id)}`;
}

const valueOf = (chat: SendChat): string => chatValue(chat.platform, chat.id);

function idEnd(id: string, others: readonly string[]): string {
  let length = 4;
  while (length < id.length && others.some((other) => other.endsWith(id.slice(-length)))) length += 1;
  return id.slice(-length);
}

function chatOptions(dir: RecipientDirectory): FormOption[] {
  const chats = sendableChats(dir);
  return chats.map((chat) => {
    const twins = chats.filter((one) => one !== chat && one.platform === chat.platform && one.label === chat.label);
    return {
      value: valueOf(chat),
      label: escapeText(chat.label),
      detail: [BOT_PLATFORM_NAMES[chat.platform], ...(twins.length > 0 ? [idEnd(chat.id, twins.map(({ id }) => id))] : [])].join(' · '),
      told: `${escapeText(chatWord(dir, chat))} (${BOT_PLATFORM_NAMES[chat.platform]})`,
    };
  });
}

async function composeSend(args: Args): Promise<ActionForm | null> {
  const dir = await readChats?.();
  const chat = dir ? sendChatNamed(dir, args) : '';
  if (!dir || typeof chat === 'string') return null;
  return {
    surface: 'message',
    rev: 0,
    fields: [
      { key: 'to', type: 'choice', value: valueOf(chat), options: chatOptions(dir), editable: true, required: true },
      { key: 'text', type: 'multiline', value: str(args.message), editable: true, required: true },
    ],
  };
}

function chatLost(dir: RecipientDirectory | undefined, value: string): FormText {
  const platform = SEND_PLATFORMS.find((one) => value.startsWith(`${one}:`));
  return dir && platform && !dir.connected[platform]
    ? { key: 'agent.confirm.form.message.botOff', vars: { bot: BOT_PLATFORM_NAMES[platform] } }
    : { key: 'agent.confirm.form.message.botChatGone' };
}

async function applySendEdits(args: Args, edits: FormEdits, form: ActionForm): Promise<EditedCall> {
  const dir = await readChats?.();
  const chat = dir && sendableChats(dir).find((one) => valueOf(one) === edits.to);
  if (!dir || !chat) return { errors: { to: chatLost(dir, str(edits.to)) } };
  const text = str(edits.text);
  const max = overTextMax(chat.platform, text);
  if (max !== null) return { errors: { text: { key: 'agent.confirm.form.error.tooLong', vars: { max: String(max) } } } };
  const facts: ApprovedBotSend = { platform: chat.platform, chatId: chat.id };
  if (edits.to === form.fields.find(({ key }) => key === 'to')?.value) return { args: { ...args, message: text }, facts };
  return { args: { ...args, to: chatWord(dir, chat), platform: chat.platform, message: text }, facts };
}

const ACTION: DescribedRow = { key: 'action', value: 'send a message with a Yobi bot', valueKey: 'agent.mcp.confirm.action.sendBot' };

export const YOBI_SEND_PARTS: Pick<ToolContract, 'compose' | 'applyEdits' | 'describe' | 'effects' | 'targetKey' | 'label'> = {
  compose: composeSend,
  applyEdits: applySendEdits,
  describe: () => [ACTION],
  effects: async (args) => {
    const dir = await readChats?.();
    const chat = dir ? sendChatNamed(dir, args) : '';
    return [
      { key: 'recipients', value: typeof chat === 'string' ? escapeText(str(args.to)) : `${escapeText(chat.label)} (${BOT_PLATFORM_NAMES[chat.platform]})` },
      { key: 'content', value: escapeText(str(args.message).trim()) },
    ];
  },
  targetKey: (args) => `yobi_send:${str(args.platform)}:${normalizeRecipientName(str(args.to))}:${digest16(str(args.message))}`,
  label: (args) => `send a message to ${str(args.to)}${str(args.platform) ? ` on ${str(args.platform)}` : ''} with a Yobi bot`,
};
