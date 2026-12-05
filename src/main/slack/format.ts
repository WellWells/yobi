import { renderChatMarkdown, splitChatMessage, type ChatDialect } from '../botChat/chatMarkdown';

export const SLACK_MESSAGE_MAX = 2_900;
export const SLACK_LABEL_MAX = 75;
export const SLACK_BUTTONS_MAX = 25;
export const SLACK_FILE_MAX_BYTES = 50 * 1_024 * 1_024;
export const SLACK_FILES_MAX = 10;

function escapeSlack(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export const SLACK_DIALECT: ChatDialect = {
  bold: (text) => (text ? `*${text}*` : ''),
  italic: (text) => (text ? `_${text}_` : ''),
  strike: (text) => (text ? `~${text}~` : ''),
  code: (text) => `\`${escapeSlack(text).replace(/`/g, 'ˋ')}\``,
  link: (label, href) => `<${href.replace(/[|>]/g, encodeURIComponent)}|${label.replace(/[|>]/g, ' ')}>`,
  escape: escapeSlack,
  escapeCode: escapeSlack,
};

export function slackMessages(markdown: string): string[] {
  return splitChatMessage(renderChatMarkdown(markdown, SLACK_DIALECT), SLACK_MESSAGE_MAX);
}
