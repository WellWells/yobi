import type { messagingApi } from '@line/bot-sdk';

export interface LineCarouselItem {
  label: string;
  image: string;
  text: string;
}

export const LINE_CAROUSEL_MAX = 12;
export const LINE_ACTION_TEXT_MAX = 300;
const ALT_TEXT_MAX = 400;

export function pickCarouselMessage(items: readonly LineCarouselItem[], altText: string): messagingApi.FlexMessage {
  const bubbles = items.slice(0, LINE_CAROUSEL_MAX).map((item): messagingApi.FlexBubble => {
    const tap: messagingApi.MessageAction = { type: 'message', text: item.text };
    return {
      type: 'bubble',
      size: 'micro',
      hero: { type: 'image', url: item.image, size: 'full', aspectRatio: '9:16', aspectMode: 'cover', action: tap },
      body: {
        type: 'box',
        layout: 'vertical',
        paddingAll: '8px',
        contents: [{ type: 'text', text: item.label, size: 'sm', align: 'center', wrap: true }],
      },
      action: tap,
    };
  });
  return {
    type: 'flex',
    altText: Array.from(altText.trim() || items.map((item) => item.label).join(' ')).slice(0, ALT_TEXT_MAX).join(''),
    contents: { type: 'carousel', contents: bubbles },
  };
}
