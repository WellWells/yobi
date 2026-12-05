import type { messagingApi } from '@line/bot-sdk';

export const FLEX_LABEL_MAX = 40;
const ALT_TEXT_MAX = 400;

export const CHECKED = '☑';
export const UNCHECKED = '☐';

export function clip(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : text;
}

export function flexButton(label: string, data: string, style: messagingApi.FlexButton.StyleEnum): messagingApi.FlexButton {
  return { type: 'button', style, height: 'sm', action: { type: 'postback', label: clip(label, FLEX_LABEL_MAX), data } };
}

export function flexText(value: string, extra: Partial<messagingApi.FlexText> = {}): messagingApi.FlexText {
  return { type: 'text', text: value, wrap: true, size: 'sm', ...extra };
}

export function flexBubble(lines: messagingApi.FlexText[], buttons: messagingApi.FlexButton[], altText: string): messagingApi.FlexMessage {
  return {
    type: 'flex',
    altText: clip(altText, ALT_TEXT_MAX),
    contents: {
      type: 'bubble',
      body: { type: 'box', layout: 'vertical', spacing: 'md', contents: lines },
      ...(buttons.length > 0 ? { footer: { type: 'box', layout: 'vertical', spacing: 'sm', contents: buttons } } : {}),
    },
  };
}
