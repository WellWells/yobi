import type { ConversationDoc } from '../../shared/conversationDoc';
import type { AgentReplyContext } from '../../shared/types';
import type { lyricsTranslationIntent } from '../../shared/lyricsTranslation';
import { lyricsLookupMessage, lyricsReply } from './lyricsOutput';
import { engineLanguage } from '../translate/engineLanguages';
import { createTranslator } from '../translate/translateService';
import type { TranslateLanguage } from '../../shared/translateLanguages';
import { config } from '../config';
import { getLangCache, t } from '../i18n';
import { sendLog } from '../helpers';

interface LyricsForTranslation {
  text: string;
  /** The ordinary chat response or the catalogue title. Never derive this from displayed words. */
  title?: string;
}

/** A follow-up addresses the last answer. A quoted bot message can identify an older recording in the same chat. */
export function previousLyrics(doc: ConversationDoc | null | undefined, replyTo: AgentReplyContext | undefined, intent: NonNullable<ReturnType<typeof lyricsTranslationIntent>>): LyricsForTranslation | undefined {
  if (intent.quotes.length) {
    const matches = doc?.turns.slice().reverse().filter((turn) => typeof turn.meta.lyrics === 'string')
      .flatMap((turn) => [turn.meta.lyrics, turn.meta.tr?.text]).filter((text): text is string => typeof text === 'string');
    const quotedLyrics = matches?.find((text) => intent.quotes.every((part) => text.includes(part)));
    if (quotedLyrics) return { text: quotedLyrics };
  }
  if (!replyTo) {
    const turn = intent.refersToLyrics ? doc?.turns.slice().reverse().find((entry) => typeof entry.meta.lyrics === 'string') : doc?.turns.at(-1);
    return typeof turn?.meta.lyrics === 'string' ? { text: turn.meta.lyrics, title: turn.response } : undefined;
  }
  if (!replyTo.self || !replyTo.text.trim()) return undefined;
  const quote = replyTo.text.trim();
  const known = doc?.turns.slice().reverse().find((turn) => typeof turn.meta.lyrics === 'string' && turn.meta.lyrics.includes(quote));
  // A bot flow can have delivered this recording before a Yobi conversation existed.
  if (known?.meta.lyrics) return { text: known.meta.lyrics, title: known.response };
  return /^[^\n]+ — [^\n]+\n\n[^\s]/u.test(quote) ? { text: quote } : undefined;
}

export async function lyricsTranslationReply(
  intent: NonNullable<ReturnType<typeof lyricsTranslationIntent>>, previous: LyricsForTranslation | undefined,
  readAllowed: boolean, translateAllowed: boolean, signal: AbortSignal,
): Promise<{ answer: string; displayText?: string } | null> {
  const strings = getLangCache();
  if (!intent.lookup && !previous) return intent.refersToLyrics ? { answer: t(strings, 'lyrics.needTitle') } : null;
  if (intent.quotes.length && !intent.quotes.every((quote) => previous?.text.includes(quote))) return { answer: t(strings, 'lyrics.needTitle') };
  if (!readAllowed) return { answer: t(strings, 'bot.access.denied', { capability: t(strings, 'settings.mcp.lyrics.title') }) };
  if (!translateAllowed) return { answer: t(strings, 'lyrics.translateAccess') };
  if (!intent.target) return { answer: t(strings, 'lyrics.translateTarget') };
  let source = previous?.text;
  let title = previous?.title;
  if (intent.lookup) {
    const { findLyrics } = await import('./lyricsConnection');
    const result = await findLyrics(intent.lookup, signal);
    if (!result.document) return { answer: lyricsLookupMessage(result) };
    source = lyricsReply(result.document);
    title = result.document.title;
  }
  if (intent.quotes.length) source = intent.quotes.join('\n\n');
  if (!source) return null;
  const boundary = intent.quotes.length ? -1 : source.indexOf('\n\n');
  const heading = boundary > 0 ? source.slice(0, boundary) : '';
  const first = heading.split('\n', 1)[0];
  const preserveHeading = first && (first === title || first.includes(' — '));
  try {
    const words = await translateLyricsText(preserveHeading ? source.slice(boundary + 2) : source, intent.target, signal);
    return { answer: title || t(strings, 'settings.mcp.lyrics.title'), displayText: preserveHeading ? `${heading}\n\n${words}` : words };
  } catch {
    signal.throwIfAborted();
    return { answer: t(strings, 'lyrics.translateFailed') };
  }
}

const translate = createTranslator({ fetchFn: (url, init) => fetch(url, init) });

/** Translate only the words. Keep blank verses and any synced-lyrics time tags in place. */
export async function translateLyricsText(text: string, to: TranslateLanguage, signal: AbortSignal): Promise<string> {
  const target = engineLanguage(to);
  if (!target || config.translateConnectorEnabled === false) throw new Error(t(getLangCache(), 'lyrics.translateAccess'));
  signal.throwIfAborted();
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const stamps = lines.map((line) => /^(?:\[\d+:\d{2}(?:[.:]\d+)?\]\s*)+/u.exec(line)?.[0] ?? '');
  sendLog(`🌐 [Lyrics] Microsoft → ${target.tag} (${lines.length} lines)`);
  try {
    const result = await translate({ lines: lines.map((line, i) => line.slice(stamps[i].length)), from: null, to: target, signal });
    signal.throwIfAborted();
    return result.lines.map((line, i) => `${stamps[i]}${line}`).join('\n');
  } catch {
    signal.throwIfAborted();
    throw new Error(t(getLangCache(), 'lyrics.translateFailed'));
  }
}
