import { withoutKbLinks } from '../../shared/knowledgeBase';
import { markdownToLineText } from '../line/format';

export const SPEECH_MAX = 600;

const SOURCE_ENTRY = /^\s*(?:[-*•]\s*)?(?:\[\d{1,3}\]|\d{1,3}\.)\s*\[[^\]]*\]\(.*\)\s*$/;
const HEADING = /^\s*#{1,6}\s/;

function withoutSourceList(markdown: string): string {
  const lines = markdown.trimEnd().split('\n');
  let end = lines.length;
  while (end > 0 && (SOURCE_ENTRY.test(lines[end - 1]) || !lines[end - 1].trim())) end -= 1;
  if (end === 0 || !lines.slice(end).some((line) => SOURCE_ENTRY.test(line))) return markdown;
  while (end > 1 && (HEADING.test(lines[end - 1]) || /^\s*(?:-{3,}|\*{3,})\s*$/.test(lines[end - 1]) || !lines[end - 1].trim())) end -= 1;
  return lines.slice(0, end).join('\n');
}

function cutAtSentence(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const stop = Math.max(...['。', '！', '？', '. ', '! ', '? ', '\n'].map((mark) => head.lastIndexOf(mark)));
  return `${(stop > max / 3 ? head.slice(0, stop + 1) : head).trim()}`;
}

export function spokenText(answer: string, max = SPEECH_MAX): string {
  const body = withoutSourceList(withoutKbLinks(answer))
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[\d{1,3}\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[\d{1,3}\]/g, '');
  const plain = markdownToLineText(body)
    .replace(/https?:\/\/[^\s）)，。、]+/g, '')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]+ ?/gu, '')
    .replace(/^[ \t]*[•☐☑][ \t]*/gm, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([，。、！？,.!?])/g, '$1')
    .replace(/\n{2,}/g, '\n')
    .trim();
  return cutAtSentence(plain, max);
}
