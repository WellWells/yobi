import type { messagingApi } from '@line/bot-sdk';
import { FLEX_LABEL_MAX, clip } from './flexParts';
import { LINE_POSTBACK_DATA_MAX, linePostbackData } from './postbackRouter';

export const LINE_FLOW_BUTTON_PREFIX = 'fb';
export const LINE_MENU_TEXT_MAX = 2_000;

const ROW_MAX_BUTTONS = 3;
const ALT_TEXT_MAX = 400;

const LINE_IMAGE_PATH_RE = /[.@](?:jpe?g|png)$/i;
const LINE_VIDEO_PATH_RE = /\.mp4$/i;

export function isHttpsPath(attachment: string, pattern: RegExp): boolean {
  if (!/^https:\/\//i.test(attachment)) return false;
  try {
    return pattern.test(new URL(attachment).pathname);
  } catch {
    return false;
  }
}

export function isLineSendableImage(attachment: string): boolean {
  return isHttpsPath(attachment, LINE_IMAGE_PATH_RE);
}

export function isLineSendableVideo(attachment: string, preview: string): boolean {
  return isHttpsPath(attachment, LINE_VIDEO_PATH_RE) && isLineSendableImage(preview);
}

export interface LineMenuButton {
  label: string;
  line: string;
  rowStart?: boolean;
}

export interface LineFlowMenu {
  image?: string;
  text: string;
  buttons: readonly LineMenuButton[];
  altText: string;
}

export function lineMenuFits(text: string, buttons: readonly LineMenuButton[]): boolean {
  return buttons.length > 0
    && Array.from(text).length <= LINE_MENU_TEXT_MAX
    && buttons.every((b) => `${LINE_FLOW_BUTTON_PREFIX}:${b.line}`.length <= LINE_POSTBACK_DATA_MAX);
}

export function lineMenuRows<T extends { rowStart?: boolean }>(buttons: readonly T[]): T[][] {
  if (!buttons.some((b) => b.rowStart)) return buttons.map((b) => [b]);
  const groups: T[][] = [];
  for (const button of buttons) {
    if (button.rowStart || groups.length === 0) groups.push([]);
    groups[groups.length - 1].push(button);
  }
  return groups.flatMap((group) => {
    const size = Math.ceil(group.length / Math.ceil(group.length / ROW_MAX_BUTTONS));
    const rows: T[][] = [];
    for (let i = 0; i < group.length; i += size) rows.push(group.slice(i, i + size));
    return rows;
  });
}

function menuButton(button: LineMenuButton): messagingApi.FlexButton {
  const label = clip(button.label, FLEX_LABEL_MAX);
  return {
    type: 'button',
    style: 'secondary',
    height: 'sm',
    flex: 1,
    action: { type: 'postback', label, data: linePostbackData(LINE_FLOW_BUTTON_PREFIX, button.line), displayText: label },
  };
}

export function lineMenuMessage(menu: LineFlowMenu): messagingApi.FlexMessage {
  const rows: messagingApi.FlexBox[] = lineMenuRows(menu.buttons).map((row) => ({
    type: 'box',
    layout: 'horizontal',
    spacing: 'sm',
    contents: row.map(menuButton),
  }));
  const text = menu.text.trim();
  return {
    type: 'flex',
    altText: clip(menu.altText.trim() || text || menu.buttons.map((b) => b.label).join(' '), ALT_TEXT_MAX),
    contents: {
      type: 'bubble',
      ...(menu.image ? { hero: { type: 'image', url: menu.image, size: 'full', aspectRatio: '16:9', aspectMode: 'cover' } } : {}),
      ...(text ? { body: { type: 'box', layout: 'vertical', contents: [{ type: 'text', text, wrap: true, size: 'sm' }] } } : {}),
      footer: { type: 'box', layout: 'vertical', spacing: 'sm', contents: rows },
    },
  };
}
