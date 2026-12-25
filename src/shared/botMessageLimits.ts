export const TELEGRAM_MESSAGE_MAX = 4_096;

export const LINE_TEXT_MAX = 5_000;

export const DISCORD_MESSAGE_MAX = 2_000;

export const SLACK_MESSAGE_MAX = 2_900;

export function escapeSlack(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
