import { intentView, maskQuoted, negatedBefore, normalizeIntentText, splitInstructionHead, stripMaterial } from '../../shared/intentText';
import { MEMORY_CURATE_NOTE_MAX_CHARS } from '../../shared/memoryCurate';
import { cleanMemoryText } from '../../shared/userMemory';
import type { MemoryOp } from './memoryProtocol';

export type MemoryAccess = 'none' | 'read' | 'readWrite';

export interface MemoryAccessContext {
  surface: 'app' | 'hotkey' | 'bot' | 'flow';
  temporary?: boolean;
  botSelfPrivate?: boolean;
  flowOptIn?: boolean;
}

export function memoryAccess(enabled: boolean, ctx: MemoryAccessContext): MemoryAccess {
  if (!enabled) return 'none';
  switch (ctx.surface) {
    case 'app':
      return ctx.temporary ? 'none' : 'readWrite';
    case 'bot':
      return ctx.botSelfPrivate ? 'readWrite' : 'none';
    case 'flow':
      return ctx.flowOptIn ? 'read' : 'none';
    default:
      return 'none';
  }
}

function ownWords(text: string): string {
  return stripMaterial(text);
}

const POINTS_BACK = /上面|上述|以上|上方|前面|(?<![a-z])above(?![a-z])/i;
const POINTS_ON = /下面|下方|以下|如下|(?<![a-z])(?:below|following)(?![a-z])/i;
const TRANSFORM = /翻譯|翻译|翻成|譯成|译成|改寫|改写|潤飾|润饰|潤稿|润稿|校對|校对|摘要|總結|总结|(?<![a-z])(?:translate|rewrite|proofread|paraphrase|summari[sz]e|summary)(?![a-z])/i;
const RESPOND = /回覆|回复|回信|回這|回这|回那|回一封|(?<![a-z])(?:reply|respond)(?![a-z])/i;
const QUESTION_LINE = /[?？]\s*$|[嗎吗呢]\s*$|是什麼意思|是什么意思|(?<![a-z])what\s+does\s+[^.?!\n]{0,40}mean(?![a-z])/i;
const COLON_END = /[：:]\s*$/;

function worksOnText(line: string): boolean {
  return TRANSFORM.test(line) || RESPOND.test(line);
}

function intentWords(text: string): string {
  const words = maskQuoted(intentView(text).stripped);
  const lines = words.split('\n').map((line) => line.trim()).filter(Boolean);
  const first = lines[0] ?? '';
  const last = lines[lines.length - 1] ?? '';
  if (lines.length > 1) {
    if (POINTS_BACK.test(last) || worksOnText(last) || QUESTION_LINE.test(last)) return last;
    if (COLON_END.test(first) || (POINTS_ON.test(first) && worksOnText(first)) || QUESTION_LINE.test(first)) return first;
  }
  const split = splitInstructionHead(words);
  return split?.byColon && worksOnText(split.head) ? split.head : words;
}

const TIDY_ZH = '整理|統整|统整|精簡|精简|壓縮|压缩|清理|清一清|合併|合并|去重|歸納|归纳|最佳化|優化|优化';
const MEMORY_ZH = '(?:記憶|记忆)(?!體|体|卡|力)';
const TIDY_EN = '(?:tid(?:y|i)|clean|organi[sz]|reorgani[sz]|consolidat|compress|dedup|de-?duplicat|compact|prun|optimi[sz]|merg)\\w*';
const TECHNICAL_EN = '(?:usage|use|leaks?|footprint|allocat\\w*|consumption|limits?|pressure|cards?|sticks?|bandwidth|profil\\w*|dumps?|management|bloat|layout|address\\w*|maps?|regions?|buffers?|pools?|pages?|safety|model|barriers?|cache)';
const MEMORY_EN = `\\b(?:my|your|saved|personal)\\s+memor(?:y|ies)\\b(?!\\s+${TECHNICAL_EN}\\b)`;

const TIDY_INTENT_RE = new RegExp([
  `(?:${TIDY_ZH})[^。！？!?；;\\n]{0,12}${MEMORY_ZH}`,
  `${MEMORY_ZH}[^。！？!?；;\\n]{0,12}(?:${TIDY_ZH})`,
  `\\b${TIDY_EN}\\b[^.!?;\\n]{0,30}${MEMORY_EN}`,
  `${MEMORY_EN}[^.!?;\\n]{0,30}\\b${TIDY_EN}`,
].join('|'), 'i');

type IntentKind = MemoryOp['kind'];

interface MemoryCue {
  pattern: RegExp;
  kinds: readonly IntentKind[];
  stated?: boolean;
  recall?: boolean;
}

const ZH_STOP = '[^。！？!?；;\\n]';
const ADD_ZH = '新增|增加|添加|加入|加到|加進|加进|放進|放进|放到|存進|存进|存到|存入|存成|存為|存为|記進|记进|記到|记到|寫進|写进|寫入|写入|寫到|写到';
const FORGET_ZH = '刪除|删除|刪掉|删掉|清除|清空|移除|刪了|删了|刪光|删光';
const UPDATE_ZH = '更新|修改|改掉|改成|改為|改为';
const KEPT_ZH = '(?<![我])(?:你|妳)?(?:記得|记得|記住|记住|記下|记下)的';
const MEMORY_EN_OBJECT = `memor(?:y|ies)(?![a-z])(?!\\s+${TECHNICAL_EN}(?![a-z]))`;
const EN_NOT_ASKING = "(?<!(?<![a-z])(?:i|we|they|he|she|it|don['’]?t|do\\s+not|didn['’]?t|did\\s+not|can['’]?t|cannot|can\\s+not|couldn['’]?t|could\\s+not|doesn['’]?t|does\\s+not|won['’]?t|will\\s+not|never|not|to|if|might|may|often|always|easily|sometimes)\\s+)(?<!['’](?:ll|d)\\s+)(?<!(?<!(?:can|could|will|would|please)\\s+)(?<![a-z])you\\s+(?:still\\s+|even\\s+)?)";

function memoryObjectCues(verbs: string, kind: IntentKind, object: string = MEMORY_ZH): MemoryCue[] {
  return [
    { pattern: new RegExp(`(?:${verbs})${ZH_STOP}{0,12}${object}`, 'g'), kinds: [kind] },
    { pattern: new RegExp(`${object}${ZH_STOP}{0,12}(?:${verbs})`, 'g'), kinds: [kind] },
  ];
}

const SIGN_IN_NOUN = '密碼|密码|帳號|账号|帳密|账密|登入|登录';

const IN_TASK_ZH = '\\s*(?:要|一定要)?\\s*(?:回答|回覆|回复|附上|附|加上|列出|標註|标注|引用|註明|注明|字數|字数)';
const DISMISSED_ZH = '(?:剛才|刚才|剛剛|刚刚|之前|前面|上面|我)*(?:說|说|講|讲|問|问|寫|写)(?:過|过)?的(?:話|话|那些|內容|内容)?\\s*[，,、；;]';
const DISMISSED_EN = '\\s+(?:about\\s+)?(?:that|this|it\\s+all|all\\s+(?:of\\s+)?(?:that|this|it)|everything(?:\\s+(?:above|else|i\\s+said))?|what\\s+i\\s+(?:said|wrote|asked)(?:\\s+(?:earlier|before|above))?|the\\s+above)\\s*(?:[,;—–]|(?:and|then|instead|just|now)(?![a-z]))';
const DOCUMENT_ZH = '(?:履歷|履历|簡歷|简历|報告|报告|程式|程序|代碼|代码|文件|檔案|档案|文章|簡報|简报|郵件|邮件|信件|論文|论文|作業|作业|草稿|稿|圖|图|照片|表格|筆記|笔记|段落|句子|標題|标题|格式|內容|内容|這|这|code)';

const ANSWER_FORM_ZH = '(?:繁體|繁体|簡體|简体|正體|正体|中文|英文|英語|英语|日文|日語|日语|韓文|韩文|台語|台语|粵語|粤语|白話|白话|口語|口语|條列|条列|表格|敬語|敬语|English|Markdown|markdown)';
const NOT_ON_CONTENT_ZH = '(?![^，,。！？!?；;\\n]*(?:這|这|此|該|该|那個|那个|那份|那篇|附件|上面|下面|以上|以下|網頁|网页|網站|网站|連結|链接|文件|檔案|档案))';
const NOT_ON_CONTENT_EN = '(?![^.!?;\\n]*(?<![a-z])(?:this|that|these|those|attached|above|below|here|pdf|file|page|document|link)(?![a-z]))';
const PREFERENCE_ZH = `(?:你\\s*)?(?:都|一律|每次|記得|记得|叫我|稱呼我|称呼我|別再|别再|不要再|(?:改用|用|使用|說|说|講|讲|回答|回覆|回复)\\s*(?:都\\s*)?(?:用\\s*)?${ANSWER_FORM_ZH})`;
const PREFERENCE_EN = '(?:please\\s+)?(?:always|never|don[\'’]?t|do\\s+not|call\\s+me|address\\s+me|refer\\s+to\\s+me|stop|(?:answer|reply|respond|speak|talk|write)\\s+(?:(?:to\\s+)?me\\s+)?(?:only\\s+)?in)(?![a-z])';
const NOT_NARRATION_ZH = '(?!\\s*都?\\s*(?:不會|不会|會|会|沒|没|就|要靠|只能))';

const MEMORY_CUES: readonly MemoryCue[] = [
  { pattern: new RegExp(`(?:記住|记住)(?!了(?:嗎|吗|沒|没)|嗎|吗|${SIGN_IN_NOUN}|${IN_TASK_ZH})`, 'g'), kinds: ['add'], stated: true },
  { pattern: /(?<![筆笔日標标登註注速札手])(?:記下|记下|記一下|记一下)/g, kinds: ['add'], stated: true },
  { pattern: /(?:請|请|幫我|帮我)\s*(?:要)?\s*(?:記得|记得)(?=\s*(?:我|這|这|以下|下面))|(?:記得|记得)(?=\s*我)/g, kinds: ['add'], stated: true, recall: true },
  { pattern: /(?:別|别|不要)忘(?:記|记|掉)?了?\s*(?=我)/g, kinds: ['add'] },
  { pattern: /(?<![a-z])(?:don['’]?t|do\s+not)\s+forget\s+(?:that\s+)?(?=(?:i|i['’](?:m|ve|d|ll)|my|me)(?![a-z]))/gi, kinds: ['add'] },
  { pattern: /(?<![a-z])(?:want|need)\s+you\s+to\s+remember(?![a-z])(?!\s+(?:to|when|how|what|where|who|why|if|whether)(?![a-z]))/gi, kinds: ['add'] },
  { pattern: new RegExp(`(?:以後|以后|今後|今后|往後|往后)${NOT_NARRATION_ZH}\\s*(?:都|一律|每次|請|请|記得|记得|叫我|稱呼我|称呼我|回答|回覆|回复|改用|別|别|不要)${NOT_ON_CONTENT_ZH}|(?:從現在起|从现在起|從現在開始|从现在开始|從今以後|从今以后|從今天起|从今天起)\\s*[，,]?\\s*${PREFERENCE_ZH}${NOT_ON_CONTENT_ZH}`, 'g'), kinds: ['add', 'update'] },
  { pattern: new RegExp(`(?<![a-z])from\\s+now\\s+on(?![a-z])\\s*,?\\s*${PREFERENCE_EN}${NOT_ON_CONTENT_EN}`, 'gi'), kinds: ['add', 'update'] },
  { pattern: new RegExp(`${EN_NOT_ASKING}(?<![a-z])remember(?![a-z])(?!\\s+(?:to|when|how|what|where|who|why|if|whether)(?![a-z]))(?!\\s*\\?)`, 'gi'), kinds: ['add'] },
  { pattern: /(?<!(?<![a-z])help\s+me\s+(?:to\s+)?)(?<![a-z])memori[sz]e(?![a-z])(?!\s+(?:these|those|the\s+(?:words|vocabulary|list|lines|poem|lyrics)|this\s+(?:list|page|text|poem|song)|vocabulary|words)(?![a-z]))/gi, kinds: ['add'] },
  { pattern: new RegExp(`(?<![a-z])(?:add|save)(?![a-z])[^.!?;\\n]{0,30}(?<![a-z])(?:to|into)\\s+(?:the\\s+|my\\s+|your\\s+)?${MEMORY_EN_OBJECT}`, 'gi'), kinds: ['add'] },
  ...memoryObjectCues(ADD_ZH, 'add'),
  { pattern: new RegExp(`(?<![別别不沒没難难會会要易])(?:忘掉|忘記|忘记)(?!了|${SIGN_IN_NOUN}|${DISMISSED_ZH})`, 'g'), kinds: ['forget'], stated: true },
  { pattern: /(?:不要|(?<![特分區区級级類类性識识告辨鑑鉴])別|(?<![特分区级类性识告辨鉴])别)(?:記|记)(?![錯错得性])/g, kinds: ['forget'] },
  { pattern: new RegExp(`${EN_NOT_ASKING}(?<![a-z])forget(?![a-z])(?!${DISMISSED_EN})(?=\\s*$|\\s+(?:about\\s+)?(?:that|this|what|everything|all|my|me|i|it\\s+all|the\\s+(?:fact|thing|note|preference|entry|memor(?:y|ies)))(?![a-z]))`, 'gi'), kinds: ['forget'] },
  { pattern: new RegExp(`(?<![a-z])(?:delete|remove|erase)\\s+(?:that|this|the|my|your)\\s+${MEMORY_EN_OBJECT}`, 'gi'), kinds: ['forget'] },
  { pattern: /(?<![a-z])(?:delete|remove|erase|forget|clear)\s+(?:everything\s+|all\s+(?:of\s+)?)?(?:what|that|things)\s+you\s+(?:remember|know|saved|stored|kept)(?![a-z])/gi, kinds: ['forget'] },
  ...memoryObjectCues(FORGET_ZH, 'forget'),
  ...memoryObjectCues(FORGET_ZH, 'forget', KEPT_ZH),
  { pattern: new RegExp(`(?:把|將|将)我的(?:(?!${DOCUMENT_ZH})${ZH_STOP}){1,12}?(?:改成|改為|改为|更新成|更新為|更新为|換成|换成)`, 'g'), kinds: ['update'] },
  { pattern: new RegExp(`(?<![a-z])(?:update|edit|change|correct)\\s+(?:that|this|the|my|your)\\s+(?:saved\\s+|personal\\s+)?${MEMORY_EN_OBJECT}`, 'gi'), kinds: ['update'] },
  { pattern: new RegExp(`(?<![a-z])(?:update|edit|change|correct)(?![a-z])[^.!?;\\n]{1,40}?(?<![a-z])in\\s+(?:the\\s+|my\\s+|your\\s+)?${MEMORY_EN_OBJECT}`, 'gi'), kinds: ['update'] },
  ...memoryObjectCues(UPDATE_ZH, 'update'),
  ...memoryObjectCues(UPDATE_ZH, 'update', KEPT_ZH),
];

const CLAUSE_BEFORE = /[，,。.！!？?；;：:\n\s]|(?<![為为除])了(?![解結结])(?=[㐀-鿿])/g;
const SENTENCE_END = /[。！!？?\n]/;

function clauseBefore(text: string, index: number): string {
  let from = 0;
  for (const match of text.slice(0, index + 1).matchAll(CLAUSE_BEFORE)) {
    const end = (match.index ?? 0) + match[0].length;
    if (end <= index) from = end;
  }
  return text.slice(from, index);
}

function statedNotAsked(text: string, index: number): boolean {
  const clause = clauseBefore(text, index).replace(/[我你他她]的/g, '');
  if (/幫|帮|請|请|麻煩|麻烦|讓|让|叫|替|給我|给我|你(?:要|得|必須|必须|務必|务必|就|可以|可不可以|能不能|能)/.test(clause)) return false;
  return /[我你他她]/.test(clause);
}

function inQuestion(text: string, index: number): boolean {
  const rest = text.slice(index);
  const end = rest.search(SENTENCE_END);
  const sentence = end < 0 ? rest : rest.slice(0, end + 1);
  return /[嗎吗?？]/.test(sentence);
}

export function memoryIntentKinds(userText: string): Set<IntentKind> {
  const text = intentWords(userText);
  const kinds = new Set<IntentKind>();
  for (const cue of MEMORY_CUES) {
    for (const match of text.matchAll(cue.pattern)) {
      const index = match.index ?? 0;
      if (negatedBefore(text, index)) continue;
      if (cue.stated && statedNotAsked(text, index)) continue;
      if (cue.recall && inQuestion(text, index)) continue;
      for (const kind of cue.kinds) kinds.add(kind);
      break;
    }
  }
  if (hasTidyIntent(userText)) kinds.add('review');
  return kinds;
}

export function hasExplicitMemoryIntent(userText: string): boolean {
  return memoryIntentKinds(userText).size > 0;
}

export function hasTidyIntent(userText: string): boolean {
  return TIDY_INTENT_RE.test(intentWords(userText));
}

export function withTidyReview(ops: readonly MemoryOp[], userText: string): MemoryOp[] {
  if (ops.some((op) => op.kind === 'review') || !hasTidyIntent(userText)) return [...ops];
  return [...ops, { kind: 'review', text: cleanMemoryText(ownWords(userText)).slice(0, MEMORY_CURATE_NOTE_MAX_CHARS) }];
}

export interface MemoryAdmission {
  ops: MemoryOp[];
  blocked: number;
}

export function admitMemoryOps(
  ops: readonly MemoryOp[],
  ctx: { tainted: boolean; userText: string; onDrop?: (reason: string) => void },
): MemoryAdmission {
  if (ops.length === 0) return { ops: [], blocked: 0 };
  if (!ctx.tainted) return { ops: [...ops], blocked: 0 };
  const asked = memoryIntentKinds(ctx.userText);
  let ownAdds = 0;
  const admitted = ops.filter((op) => {
    if (asked.has(op.kind)) return true;
    const reason = op.kind !== 'add' ? 'not asked for'
      : ownAdds >= TAINTED_OWN_ADDS_MAX ? 'over the per-turn cap'
      : uncitedReason(op, ctx.userText);
    if (reason) {
      ctx.onDrop?.(`${op.kind}: ${reason}`);
      return false;
    }
    ownAdds += 1;
    return true;
  });
  return { ops: admitted, blocked: ops.length - admitted.length };
}

export const TAINTED_OWN_ADDS_MAX = 2;

const QUOTE_MIN_CHARS = 4;
const COVER_RUN = 3;
const CJK_COVER_RUN = 2;
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const MIN_FACT_COVERAGE = 0.6;
const MAX_UNCOVERED_CHARS = 6;
const SUBJECT_CHARS = 4;

function factCoverage(fact: string, quote: string): { covered: number; share: number; uncovered: number } {
  const chars = [...comparable(withoutDates(fact))];
  const quoted = comparable(quote);
  const marked = new Array<boolean>(chars.length).fill(false);
  for (let start = 0; start < chars.length; start += 1) {
    const run = CJK.test(chars[start]) && CJK.test(chars[start + 1] ?? '') ? CJK_COVER_RUN : COVER_RUN;
    if (start + run > chars.length || !quoted.includes(chars.slice(start, start + run).join(''))) continue;
    for (let index = start; index < start + run; index += 1) marked[index] = true;
  }
  const covered = marked.filter(Boolean).length;
  const firstCovered = marked.indexOf(true);
  const subject = firstCovered < 0 ? 0 : Math.min(firstCovered, SUBJECT_CHARS);
  const counted = chars.length - subject;
  return { covered, share: counted <= 0 ? 0 : covered / counted, uncovered: counted - covered };
}

const IDENTIFIER_RE = /https?:\/\/\S+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|@\w{2,}|\d{3,}/gi;
const DATE_RE = /\d{4}\s*(?:[-/.年]\s*\d{1,2}(?:\s*[-/.月]\s*\d{1,2}\s*日?|\s*月)?|年)/g;

function withoutDates(text: string): string {
  return normalizeIntentText(text).replace(DATE_RE, ' ');
}

function comparable(text: string): string {
  return normalizeIntentText(text).toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
}

export function citesUserWords(op: Extract<MemoryOp, { kind: 'add' }>, userText: string): boolean {
  return uncitedReason(op, userText) === undefined;
}

export type UncitedReason = 'no source' | 'source not typed by the user' | 'not a restatement' | 'planted identifier';

export function uncitedReason(op: Extract<MemoryOp, { kind: 'add' }>, userText: string): UncitedReason | undefined {
  const own = comparable(ownWords(userText));
  const quote = comparable(op.quote ?? '');
  if (quote.length < QUOTE_MIN_CHARS) return 'no source';
  if (!own.includes(quote)) return 'source not typed by the user';
  const coverage = factCoverage(op.text, op.quote ?? '');
  if (coverage.covered < COVER_RUN || coverage.share < MIN_FACT_COVERAGE || coverage.uncovered > MAX_UNCOVERED_CHARS) return 'not a restatement';
  const identifiers = withoutDates(op.text).match(IDENTIFIER_RE) ?? [];
  return identifiers.every((identifier) => own.includes(comparable(identifier))) ? undefined : 'planted identifier';
}
