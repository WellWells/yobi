import { splitQuotedPrompt } from './composerQuotes';
import { lyricsCommandInput, type DirectLyricsInput } from './lyricsInput';
import { languageDisplayName, TRANSLATE_LANGUAGES, uiTargetLanguage, type TranslateLanguage } from './translateLanguages';

export const MICROSOFT_TRANSLATOR = 'builtin://translate';

const VERB = /翻[譯译](?:[成為为到])?|翻[成為为]|[譯译][成為为]|(?:please\s+)?translate(?:\s+(?:into|to))?|\btranslation\b/iu;
const REFERENCE = /^(?:(?:這|这|那|上|剛剛|刚刚|剛才|刚才|前面|上面|以上|前述|上一[首則则段]|這首|这首|這段|这段|它|其|上述|整首|全部|完整|的|首|段|歌|他|[個个]|[則则]|歌曲|歌[詞词]|字幕|內容|内容|\s)+|(?:(?:the|these|those|above|previous|song|lyrics|captions|subtitles|them|it|this|that|please)\s*)+)$/iu;

interface LyricsTranslationIntent {
  message: string;
  quotes: string[];
  refersToLyrics: boolean;
  /** No lookup means the visible lyrics from this conversation, or the bot reply being quoted. */
  lookup: DirectLyricsInput | null;
  /** null means an explicit, unrecognized target, never a guess. */
  target: TranslateLanguage | null;
}

function targetLanguage(value: string, locale: string): TranslateLanguage | null {
  const folded = value.trim().toLowerCase();
  if (!folded) return uiTargetLanguage(locale);
  if (/^(?:繁中|繁[體体](?:中[文語语])?|正[體体](?:中文)?|traditional chinese|zh-hant)$/u.test(folded)) return 'zh-TW';
  if (/^(?:[簡简]中|[簡简][體体](?:中[文語语])?|simplified chinese|zh-hans)$/u.test(folded)) return 'zh-CN';
  if (/^(?:中[文語语]|chinese|zh)$/u.test(folded)) return uiTargetLanguage(locale) === 'zh-CN' ? 'zh-CN' : 'zh-TW';
  const normalize = (name: string): string => name.toLowerCase().replace(/[語语文]$/u, '');
  return TRANSLATE_LANGUAGES.find((tag) => folded === tag.toLowerCase() || ['en', 'zh-TW', 'zh-CN', locale].some(
    (language) => normalize(languageDisplayName(tag, language)) === normalize(folded),
  )) ?? null;
}

export function lyricsTranslationIntent(goal: string, locale: string): LyricsTranslationIntent | null {
  const { message, quotes } = goal.startsWith('>') ? splitQuotedPrompt(goal) : { message: goal, quotes: [] };
  if (message.length > 500 || /[\r\n]/u.test(message)) return null;
  const text = message.normalize('NFKC').trim().replace(/^[請请](?:問|问)?\s*/u, '').replace(/^(?:幫我|帮我|給我|给我|我要|我想要|麻煩|麻烦|可以|能否|能不能|能|請|请|please)\s*/iu, '')
    .replace(/(?:使用|用|透過|通过)(?:內建|内建)?\s*(?:微[軟软]|microsoft)(?:\s+translator)?\s*/iu, '')
    .replace(/[嗎吗呢吧。.!！?？\s]+$/u, '');
  if (/不要|不用|別翻|别翻|\b(?:don't|not)\b/iu.test(text)) return null;
  const verb = VERB.exec(text);
  if (!verb) return null;
  let subject = text.slice(0, verb.index).trim().replace(/(?:[,，、]\s*|(?:並|并|再|然後|然后|可以|能否|幫我|帮我|請|请|請幫我|请帮我)\s*)+$/u, '').replace(/^(?:把|將|将)\s*/u, '');
  let target = text.slice(verb.index + verb[0].length).trim().replace(/^一下\s*/u, '').replace(/^[成為为到]\s*/u, '');
  // "Translate the lyrics into English", in English or Chinese.
  const withTarget = /^(.+?)(?:\s+(?:into|to)\s+|[成為为到])(.+)$/iu.exec(target);
  if (!subject && withTarget) {
    subject = withTarget[1].trim();
    target = withTarget[2].trim();
  }
  if (!subject && (REFERENCE.test(target) || /歌[詞词]|字幕|\blyrics\b|https?:\/\//iu.test(target))) {
    subject = target;
    target = '';
  }
  if (subject && !target) {
    const postfix = /^(.*?)(繁[體体]中文|[簡简][體体]中文|中文|英文|日文|韓文|韩文|\benglish)\s*$/iu.exec(subject);
    if (postfix) {
      subject = postfix[1].trim();
      target = postfix[2];
    }
  }
  subject = subject.replace(/(?:\s+and|[和與与並并及跟、，,])\s*$/iu, '').trim();
  const named = Boolean(subject) && !REFERENCE.test(subject);
  const lookup = named ? lyricsCommandInput(subject) : null;
  if (named && !lookup) return null;
  const language = targetLanguage(target, locale);
  if (!subject && !language && !/(?:[成為为到]|\b(?:into|to))$/iu.test(verb[0]) && !/[文語语]$/u.test(target)) return null;
  const refersToLyrics = /歌[詞词]|字幕|\b(?:lyrics|subtitles|captions)\b/iu.test(text);
  return { message, quotes, lookup, refersToLyrics, target: language };
}
