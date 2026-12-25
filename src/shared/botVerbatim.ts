export interface VerbatimPart {
  text: string;
  code: boolean;
}

export function verbatimParts(text: string): VerbatimPart[] {
  const parts: VerbatimPart[] = [];
  let from = 0;
  for (const block of text.matchAll(/^(`{3,})\n([\s\S]*?)\n\1$\n?/gm)) {
    if (block.index > from) parts.push({ text: text.slice(from, block.index), code: false });
    parts.push({ text: block[2] ?? '', code: true });
    from = block.index + block[0].length;
  }
  if (from < text.length) parts.push({ text: text.slice(from), code: false });
  return parts;
}

const DISCORD_ADDRESS = /(https?:\/\/[^\s<]+[^<.,:;"'\]\s])/;
const DISCORD_SIGN = /[\\*_~`|[\]<]/g;
const DISCORD_LINE_START = /^([^\S\n]*)([#>-])/gm;
const DISCORD_EMOJI = /:(?=[\w+-]+:)/g;

function discordWords(text: string): string {
  return text.split(DISCORD_ADDRESS).map((piece, index) => (index % 2 === 1
    ? piece
    : piece.replace(DISCORD_SIGN, '\\$&').replace(DISCORD_EMOJI, '\\:'))).join('')
    .replace(DISCORD_LINE_START, '$1\\$2');
}

function discordCommand(command: string): string {
  return `\`\`\`\n${command.replace(/`{3,}/g, (run) => [...run].join('\u200b'))}\n\`\`\``;
}

export function discordVerbatim(text: string): string {
  const parts = verbatimParts(text);
  return parts.map(({ text: piece, code }, index) => {
    if (!code) return discordWords(piece);
    return `${discordCommand(piece)}${index < parts.length - 1 ? '\n' : ''}`;
  }).join('');
}

interface SlackText { type: 'text'; text: string }

export interface SlackRichText {
  type: 'rich_text';
  elements: Array<{ type: 'rich_text_section' | 'rich_text_preformatted'; elements: SlackText[] }>;
}

export function slackVerbatimBlock(text: string): SlackRichText {
  return {
    type: 'rich_text',
    elements: verbatimParts(text).map(({ text: piece, code }) => ({
      type: code ? 'rich_text_preformatted' : 'rich_text_section',
      elements: [{ type: 'text', text: piece }],
    })),
  };
}
