import { DISCORD_MESSAGE_MAX } from '../../shared/botMessageLimits';
import { renderChatMarkdown, splitChatMessage, type ChatDialect } from '../botChat/chatMarkdown';

export { DISCORD_MESSAGE_MAX };
export const DISCORD_ROW_BUTTONS = 5;
export const DISCORD_ROWS = 5;
export const DISCORD_LABEL_MAX = 80;
export const DISCORD_FILES_MAX = 10;
export const DISCORD_FILE_MAX_BYTES = 10 * 1_024 * 1_024;

const DISCORD_MARKUP = /([\\*_~`|>])/g;

export const DISCORD_DIALECT: ChatDialect = {
  bold: (text) => (text ? `**${text}**` : ''),
  italic: (text) => (text ? `*${text}*` : ''),
  strike: (text) => (text ? `~~${text}~~` : ''),
  code: (text) => (text.includes('`') ? `\`\` ${text} \`\`` : `\`${text}\``),
  link: (label, href) => `[${label.replace(/[[\]]/g, '')}](<${href}>)`,
  escape: (text) => text.replace(DISCORD_MARKUP, '\\$1'),
};

export function discordMessages(markdown: string): string[] {
  return splitChatMessage(renderChatMarkdown(markdown, DISCORD_DIALECT), DISCORD_MESSAGE_MAX);
}
