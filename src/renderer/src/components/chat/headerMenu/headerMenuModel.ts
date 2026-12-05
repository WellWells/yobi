import type { ConversationDoc } from '../../../../../shared/conversationDoc';
import { providerOfThreadUrl } from '../../../../../shared/providerThread';
import { PROVIDER_LABELS } from '../../../../../shared/types';
import { fillTemplate } from '../../../../../shared/fillTemplate';

export const SUB_POSITION = 'left-start' as const;

const CJK_CHAR = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu;
const WORD = /[\p{L}\p{N}]+(?:['’.\-][\p{L}\p{N}]+)*/gu;

export function countReadingWords(text: string): number {
  let cjk = 0;
  const rest = text.replace(CJK_CHAR, () => {
    cjk += 1;
    return ' ';
  });
  return cjk + (rest.match(WORD)?.length ?? 0);
}

export function conversationWordCount(turns: ReadonlyArray<{ prompt: string; response: string }>): number {
  return turns.reduce((sum, turn) => sum + countReadingWords(turn.prompt) + countReadingWords(turn.response), 0);
}

export type ThreadLink =
  | { available: true; url: string; provider: string }
  | { available: false };

export function threadLink(doc: Pick<ConversationDoc, 'thread'> | null | undefined): ThreadLink {
  const url = doc?.thread.threadUrl?.trim() ?? '';
  const provider = providerOfThreadUrl(url);
  if (!provider) return { available: false };
  return { available: true, url, provider: PROVIDER_LABELS[provider] };
}

const FIRST_LINE_H1 = /^#\s+(.+)$/;

export function conversationHeaderTitle(content: string | null, fileName: string): string {
  const end = content?.indexOf('\n') ?? -1;
  const firstLine = (end >= 0 ? content?.slice(0, end) : content)?.trim() ?? '';
  const h1 = FIRST_LINE_H1.exec(firstLine)?.[1]?.trim();
  return h1 || fileName.replace(/\.md$/i, '');
}

const PREVIEW_TITLE_MAX = 120;

export function headerTitleBeforeLoad(file: { name: string; preview?: string }): string {
  const stem = file.name.replace(/\.md$/i, '');
  const preview = file.preview?.trim() ?? '';
  if (!preview || preview === file.name || /^(#|<!--)/.test(preview)) return stem;
  return Array.from(preview).length <= PREVIEW_TITLE_MAX ? preview : stem;
}

export function headerTitleFor(content: string | null, file: { name: string; preview?: string }): string {
  return content === null ? headerTitleBeforeLoad(file) : conversationHeaderTitle(content, file.name);
}

export function headerTitleToWrite(draft: string, startedFrom: string): string | null {
  const title = draft.trim();
  return title && title !== startedFrom.trim() ? title : null;
}

export function menuStatsText(
  template: string,
  turns: number,
  words: number,
  locale: string,
): string {
  const format = (value: number): string => {
    try {
      return new Intl.NumberFormat(locale).format(value);
    } catch {
      return String(value);
    }
  };
  return fillTemplate(template, { turns: format(turns), words: format(words) });
}
