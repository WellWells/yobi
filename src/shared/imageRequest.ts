import { intentView, maskQuoted, negatedBefore, negatedRightBefore } from './intentText';
import { looksLikeFlowRequest } from './flowIntent';
import { looksLikeToolRequest } from './toolIntent';
import { looksLikeWebSearchRequest } from './webIntent';
import { isDesktopBuiltinFlowId } from './linkSites/registry';
import { PROVIDER_URLS, isByokTargetUrl, providerFromUrl } from './types';

export const IMAGE_CHAT_FLOW_ID = 'builtin-image';

const MAX_REQUEST_CHARS = 400;

const MEASURE = '(?:一|兩|两|三|幾|几|\\d+)?\\s*(?:張|张|幅|個|个|隻|只|款|組|组)?';
const NOUN = '(?:圖片|图片|圖像|图像|插圖|插图|插畫|插画|照片|相片|桌布|壁紙|壁纸|頭像|头像|大頭貼|大头贴|海報|海报|貼圖|贴图|圖示|图标|頭貼|头贴|logo|LOGO|Logo|(?<![A-Za-z])(?<!(?:轉|转|做|製|制|變|变|換|换|存|輸出|输出|匯出|导出)(?:成|為|为)\\s*)(?:GIF|gif|Gif)(?![A-Za-z])|圖|图|畫(?!面)|画(?!面))';
const NOT_A_PICTURE = /(?:地圖|地图|流程圖|流程图|架構圖|架构图|心智圖|心智图|思維導圖|思维导图|甘特圖|甘特图|時序圖|时序图|序列圖|序列图|關係圖|关系图|示意圖|示意图|統計圖|统计图|長條圖|长条图|圓餅圖|圆饼图|折線圖|折线图|組織圖|组织图|拓樸|拓扑|網路圖|网络图|類別圖|类图|狀態圖|状态图|圖解|图解|圖示說明|图示说明|(?:張|张|幅|個|个)\s*(?:圖|图)\s*(?:來|来)?\s*(?:說明|说明|解釋|解释)|圖表|图表|截圖|截图|表格|ER\s*(?:圖|图)|UML)/;
const DIAGRAM_DRAWN = new RegExp(`(?:畫|画|繪|绘|做|產生|产生|生成|設計|设计)\\s*(?:一|兩|两|三|幾|几|\\d+)?\\s*(?:張|张|幅|個|个|份)?(?:(?!圖|图|畫|画|片)[^，。,.!?！？\\n]){0,12}?(?:架構|架构|流程|示意|組織|组织)`);
const TEXT_MEDIUM = /(?<![a-z])(?:python|matplotlib|seaborn|plotly|numpy|pillow|opencv|svg|css|html|javascript|typescript|js|ascii|mermaid|plantuml|graphviz|tikz|latex|emoji|excel|code|script)(?![a-z])|程式|程序(?![員员])|代碼|代码|腳本|脚本|文字畫|文字画|字元畫|字符畫|字符画|顏文字|颜文字|表情符號|表情符号|試算表|试算表/i;

const ALREADY_MADE = '(?!(?:(?<=(?<![幫帮替給给叫讓让])(?:我|他|她|同事|朋友)(?:剛剛?|刚刚?|自己|昨天|今天|之前|上次)?(?:做|畫|画|設計|设计|生成|製作|制作))好?的(?:[這这那]|圖|图)|(?<=(?<![幫帮替給给叫讓让]我)做)好的[這这那])(?![^]*?(?:畫|画|繪|绘|做|設計|设计|生成|產生|产生|製作|制作)\\s*(?:一|兩|两|三|\\d+)\\s*[張张幅個个隻只款]))';

const CJK_REQUESTS: readonly RegExp[] = [
  /(?<![計计規规企策刻比動动漫幅])(?:畫|画|繪|绘)(?!一下|(?:[一個个]\s*)?(?:重點|重点)|[個个]?\s*大?(?:餅|饼)|線|线|面|出自(?:誰|谁|哪|何))(?:一|兩|两|三|幾|几|\d|個|个|張|张|幅|隻|只|出|成)/,
  new RegExp(`(?:幫我|帮我|請|请|給我|给我)?(?:畫|画|繪|绘)(?![了過过])${ALREADY_MADE}(?:一下)?${MEASURE}[^，。,.!?！？\\n]{0,12}?${NOUN}`),
  new RegExp(`(?:生成|產生|产生|產出|产出|製作|制作|做|創作|创作|設計|设计|給我|给我|來|来|弄)(?![了過过])${ALREADY_MADE}\\s*${MEASURE}[^，。,.!?！？\\n]{0,14}?${NOUN}`),
  /(?<![學学醫医衛卫先師师考])(?:產|产|生)(?:圖|图)(?![書书鑑鉴騰腾])/,
];

const EN_REQUESTS: readonly RegExp[] = [
  /(?<![a-z])(?:draw|paint|sketch|illustrate)(?![a-z])\s+(?:me\s+)?(?:a|an|some|the|\d+|two|three|my|our)(?![a-z])(?!\s+(?:(?:(?:final|right|wrong|correct|logical|same|clear|reasonable|meaningful|quick|general|firm|valid|useful|hasty|obvious)\s+)?conclusion|comparison|distinction)s?(?![a-z-])(?!\s+(?:scene|panel|page|frame)s?(?![a-z])|[^.?!\n]{0,60}?\s+as\s+(?:an?\s+)?(?:poster|painting|mural|cartoon|comic|illustration|picture|drawing|image)s?(?![a-z]))|\s+(?:attention|inspiration)(?:\s+(?:of|from|to)(?![a-z])|\s*(?:$|[.,!?]))|\s+(?:parallel\s+(?:between|with|to)|lesson\s+from|blank(?:\s+(?:on|when)|\s*(?:$|[.,!?])))(?![a-z]))/i,
  /(?<![a-z])(?:generate|create|make|design|render|produce|give me)(?![a-z])[^.?!\n]{0,40}?(?<![a-z])(?:(?<!(?:docker|container|disk|vm)\s|(?:classifier|url|link)\s+for\s+(?:an?\s+)?|sure\s+(?:the|this|that|my|your|an?)\s+)images?(?![\s-]+(?:(?:classifier|classification|recognition|url|link|tag)s?|processing|from\s+(?:(?:this|the|my|a)\s+)?dockerfile|(?:(?:a\s+(?:bit|little)|slightly|much|\d+\s*%)\s+)?(?:smaller|bigger|larger)|load(?:s|ing)?|responsive|clickable|cent(?:er|re)(?:ed)?[\s-]+aligned|fit\s+(?:the|its)\s+(?:container|screen|div|parent|page|width)|full[\s-]width|carousel|slider|upload(?:er|s)?|cropper|resizer|compressor|component|gallery\s+component)(?![a-z]))(?!\s+(?:file|size)s?(?![a-z])(?!(?:[^.?!\n]|\.(?=\S)){0,40}(?:(?:(?<![a-z])(?:of|showing|depicting|featuring|containing|that\s+shows|with\s+(?:an?\s+)?(?!(?:python|code|javascript|typescript|java|php|ruby|node|css|html|pillow|pil|opencv|matplotlib|numpy|bash|powershell|imagemagick|ffmpeg|canvas|sharp|swift|kotlin|rust|golang)(?![a-z]))[a-z]+)|,\s*an?(?!\s+(?:lot|bit|little)))(?![a-z])|\s*[:—–]\s|\s-\s)))|(?:picture|photo|illustration|drawing|painting|logo|wallpaper|poster|icon|avatar|portrait)s?)(?![a-z])(?!\s+(?:folders?|director(?:y|ies))(?![a-z]))/i,
  /(?<![a-z])(?:make|create|generate|draw|render|produce|give me)\s+(?:me\s+)?(?:an?|some|one|two|three|\d+)\s+(?:[a-z-]+\s+){0,3}?(?:animated\s+)?gifs?(?![a-z])(?![^.?!\n]{0,30}(?<![a-z])(?:from|out of|of)\s+(?:this|that|my|the|a)\s+(?:video|clip|movie|mp4|recording)s?(?![a-z]))/i,
];

const ASKING_ABOUT = /(?:怎麼|怎么|如何|為什麼|为什么|為何|为何|教我|教學|教学|教程|方法|工具|網站|网站|哪裡|哪里|是什麼|是什么|多少錢|多少钱|多少時間|多少时间|多長時間|多长时间|多久|費用|费用|收費|收费|價錢|价钱|文法|語法|语法|什麼意思|什么意思|的意思|(?<![a-z])(?:how (?:to|do|can|does|much|long)|why|what is|what does|meaning of|grammar|grammatical(?:ly)?|which (?:tool|app|site)|tutorial)(?![a-z]))/i;
const ABILITY_QUESTION = /^(?:請問|请问)?\s*(?:你|妳|您)?\s*(?:能不能|可不可以|會不會|会不会|有沒有辦法|有没有办法|有辦法|有办法|可以|能|會|会)\s*(?:幫我|帮我)?\s*(?:畫|画|繪|绘|生成|產生|产生|產|产|生|做)\s*(?:圖片|图片|圖像|图像|圖|图|畫|画)?\s*(?:嗎|吗|呢)?\s*\??$|^(?:can|could|do|are|will)\s+you\s+(?:be\s+able\s+to\s+|able\s+to\s+)?(?:draw|paint|generate|create|make)(?:\s+(?:images?|pictures?|drawings?|art))?\s*\??$/i;
const NARRATED_BEFORE = /(?:喜歡|喜欢|愛|爱|(?<![同大小中數数化科文教留醫医])(?:學|学)|正在|剛剛|刚刚|剛才|刚才|已經|已经|曾經|曾经|以前|常常|經常|经常|總是|总是)\s*$/;
const NARRATED_AFTER = /(?:結果|结果|後來|后来)\s*(?:它|他|她|牠|祂|你|妳)|(?:它|他|她|牠|你|妳)(?:拒絕|拒绝)了/;
const TRANSLATION_ASKED = /[」』"”]\s*(?:的)?(?:翻譯|翻译|翻|譯|译)(?:成|為|为)|的(?:英文|中文|日文|韓文|韩文|英語|英语|日語|日语)(?:怎麼說|怎么说|是什麼|是什么)?\s*\??\s*$/;
const PAINTING_NOUN = /(?<![用以拿][水素]?)[國国油墨版壁字名彩描](?:畫|画)(?!(?:[一兩两三幾几\d]\s*)?[個个張张幅隻只匹條条棵朵位座頭头群]|一[些點点片堆]|出|成|畫|画|的?[風风])|(?:畫|画)家(?![裡里族具人鄉乡貓猫狗常庭門门園园屋中附])/;
const CLAUSE_START = /[^，,。.！!？?；;\n]*$/;
const WH_IN_CLAUSE = /^[^，,。.！!？?；;\n]*?(?:(?<!(?:^|[^國国油墨版壁字名彩描])[畫画繪绘][點点]?)(?:什麼|什么|甚麼|甚么|哪|誰|谁|多少|多久|幾|几)|(?<!(?:生成|產生|产生|做|製作|制作|設計|设计|(?:可以|能|幫我|帮我|給我|给我|替我|請|请)(?:畫|画|繪|绘))[^，,。.！!？?；;\n]{0,6})[嗎吗](?=\s*(?:[，,。.！!？?；;\n]|$)))/;
const ASKED_TO_DRAW = new RegExp(`(?:[，,。.！!？?；;\\n]|幫我|帮我|給我|给我|替我|請|请)\\s*(?:畫|画|繪|绘)(?![了過过])(?:一下)?${MEASURE}[^，。,.!?！？\\n]{0,12}?${NOUN}`);
const DRAW_AFTER = [CJK_REQUESTS[0], ASKED_TO_DRAW, CJK_REQUESTS[2], CJK_REQUESTS[3]];

function asksAboutPaintings(text: string): boolean {
  const noun = PAINTING_NOUN.exec(text);
  if (!noun) return false;
  const clause = text.slice(0, noun.index).search(CLAUSE_START);
  if (!WH_IN_CLAUSE.test(text.slice(clause))) return false;
  const after = text.slice(noun.index + noun[0].length);
  if (DRAW_AFTER.some((pattern) => pattern.test(after))) return false;
  return CJK_REQUESTS.every((pattern) => (pattern.exec(text)?.index ?? Infinity) >= noun.index);
}

const EN_NOT_A_PICTURE = /(?<![a-z])(?:chart|diagram|flowchart|graph|table|spreadsheet|screenshot|mermaid)s?(?![a-z])/i;

const MAX_HEAD_CHARS = 30;
const MAX_MATERIAL_CHARS = 4_000;
const HEAD_END = /(?<!\d)[：:]|[：:](?!\d)|\n/;
const INSTRUCTION_HEAD = /^(?:(?:請|请|麻煩|麻烦)\s*)?(?:你\s*)?(?:(?:可以|能)\s*)?(?:(?:幫我|帮我|替我)\s*)?(?:畫|画|繪|绘|生成|產生|产生|產出|产出|產圖|产图|生圖|生图|製作|制作|做|創作|创作|設計|设计|給我|给我|來|来|弄)|^(?:please\s+)?(?:(?:can|could) you\s+)?(?:draw|paint|sketch|illustrate|generate|create|make|design|render|produce|give me)(?![a-z])/i;

const TRANSLATE_HEAD = /^(?:(?:請|请|麻煩|麻烦)\s*)?(?:你\s*)?(?:(?:可以|能)\s*)?(?:我(?:要|想要?)\s*)?(?:(?:幫我|帮我|替我|幫忙|帮忙)\s*)?(?:[把將将][^：:\n]{0,15}?|(?:這段|这段|這句|这句|以下|下面)[^：:\n]{0,6}?)?(?:(?:翻譯|翻译)(?:一下)?(?:這段|这段|這句|这句|以下|下面)?(?:話|话)?|(?:翻譯|翻译|翻|譯|译)(?:成|為|为)?\s*(?:[英中日韓韩法德俄泰越台臺粵粤][文語语]|白話|白话|文言|繁體|繁体|簡體|简体|english|chinese|japanese))(?:\s*(?:好?[嗎吗]|[，,]?\s*(?:謝謝|谢谢)|[並并][^：:\n]{0,6}))?$|^(?:[英中日韓韩][翻譯译][英中日韓韩]|[英中日韓韩法德][文語语](?:翻譯|翻译))$|^(?:please\s+)?(?:(?:can|could) you\s+)?translate(?:\s+(?:this|that|these|it|the following|to|into|from|me)(?![a-z])|\s*$)/i;
const MAX_TRANSLATE_HEAD_CHARS = 60;
const QUOTED_TRANSLATION = /^(?:(?:請|请)\s*)?(?:(?:幫我|帮我)\s*)?把\s*[「『"“][^」』"”]+[」』"”]\s*(?:翻譯|翻译|翻|譯|译)(?:成|為|为)|^(?:please\s+)?translate\s+["“「]/i;

const TEXT_TASK = '(?:改寫|改写|重寫|重写|潤飾|润饰|潤稿|润稿|潤色|润色|摘要|總結|总结|整理|校對|校对|校稿|翻譯|翻译|解釋|解释|分析|檢查|检查|修改|修正|糾正|纠正|批改|評論|评论|回覆|回复|縮短|缩短|擴寫|扩写|歸納|归纳)';
const OTHER_HEAD = new RegExp(`(?:幫我|帮我|請|请|麻煩|麻烦|替我|幫忙|帮忙)[^：:\\n]{0,8}?${TEXT_TASK}|^${TEXT_TASK}(?:一下)?(?:以下|下面|這|这|此|那|如下)|^(?:please\\s+)?(?:(?:can|could)\\s+you\\s+)?(?:rewrite|summari[sz]e|proofread|paraphrase|explain|polish|reword|correct)(?![a-z])`, 'i');

interface Head {
  head: string;
  colon: boolean;
  kind: 'picture' | 'translate' | 'other';
}

function instructionHead(text: string): Head | null {
  const end = text.search(HEAD_END);
  if (end <= 0 || end > MAX_TRANSLATE_HEAD_CHARS) return null;
  const head = text.slice(0, end).trim();
  const colon = text[end] !== '\n';
  if (TRANSLATE_HEAD.test(head)) return { head, colon, kind: 'translate' };
  if (end > MAX_HEAD_CHARS) return null;
  if (INSTRUCTION_HEAD.test(head)) return { head, colon, kind: 'picture' };
  return OTHER_HEAD.test(head) ? { head, colon, kind: 'other' } : null;
}

function hitsLive(
  pattern: RegExp,
  text: string,
  ok: (index: number) => boolean = () => true,
  refused: (text: string, index: number) => boolean = negatedBefore,
): boolean {
  const masked = maskQuoted(text);
  const global = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
  for (const match of masked.matchAll(global)) {
    const at = match.index ?? 0;
    if (refused(masked, at) || !ok(at)) continue;
    return true;
  }
  return false;
}

function narratedAt(text: string): (index: number) => boolean {
  return (index) => !NARRATED_BEFORE.test(text.slice(Math.max(0, index - 6), index));
}

function asksForPicture(text: string): boolean {
  if (ASKING_ABOUT.test(text) || ABILITY_QUESTION.test(text) || TRANSLATION_ASKED.test(text)) return false;
  if (TEXT_MEDIUM.test(text) || NARRATED_AFTER.test(text)) return false;
  const told = narratedAt(text);
  if (CJK_REQUESTS.some((pattern) => hitsLive(pattern, text, told))) {
    return !NOT_A_PICTURE.test(text) && !DIAGRAM_DRAWN.test(text) && !EN_NOT_A_PICTURE.test(text) && !asksAboutPaintings(text);
  }
  if (EN_REQUESTS.some((pattern) => hitsLive(pattern, text))) return !EN_NOT_A_PICTURE.test(text);
  return false;
}

export function looksLikeImageRequest(text: string): boolean {
  const haystack = intentView(text).stripped;
  if (!haystack || QUOTED_TRANSLATION.test(haystack)) return false;
  const head = instructionHead(haystack);
  if (head?.kind === 'other') return false;
  if (head) return haystack.length <= MAX_MATERIAL_CHARS && asksForPicture(head.head);
  return haystack.length <= MAX_REQUEST_CHARS && asksForPicture(haystack);
}

const DRAW_STEP = '(?![^，,。.!?！？;；\\n]{0,8}?(?:畫|画|繪|绘|生成|產生|产生|做|來|来|弄|加|改成|換成|换成|放上?))';
const MORE_THAN_A_PICTURE: readonly RegExp[] = [
  new RegExp(`(?:然後|然后|接著|接着|之後|之后|順便|顺便|並且|并且|[，,]\\s*[並并]|再(?!次|一次))${DRAW_STEP}`),
  /(?<![a-z])(?:and\s+then|then|after\s+that|afterwards|also)(?![a-z])(?!\s+(?:draw|paint|sketch|generate|create|add|put|make\s+it|give\s+it)(?![a-z]))/i,
  /寄(?:給|给|信|到|出|送|去|封)|(?:傳|传|發|发|轉|转|分享|貼|贴)(?:給|给|到)|(?:傳送|传送|上傳|上传)|存(?:到|進|进|成|在我|起來|起来)|(?:儲存|储存|保存|下載|下载)(?:到|在|成)|記住|记住|記下|记下|(?:到|進|进|我的)(?:記憶|记忆)|(?:讀|读)(?:取|我)|打開我|打开我|(?:上一封|上封|這封|这封|那封|最新一封|最近一封)(?:信|郵件|邮件|mail|email)|我的(?:信箱|郵件|邮件|檔案|档案|文件|筆記|笔记|行事曆|行事历|日曆|日历)/i,
  /(?<![a-z])(?:e-?mail|send|upload|save|post|share|forward)\s+(?:it|this|that|them|the\s+(?:image|picture|file)|to|as|on|into)(?![a-z])|(?<![a-z])(?:remember|memori[sz]e)(?![a-z])|\.(?:pdf|docx?|xlsx?|pptx?|txt|csv|md)(?![a-z])/i,
  /寄(?![居生託托宿養养])|(?:e-?mail|mail|line|私訊|私讯|簡訊|简讯|訊息|讯息)\s*(?:給|给)|(?:傳|传|發|发|丟|丢|po|貼|贴|放|轉|转)\s*(?:[a-z]+\s*)?(?:給|给|到)|po\s*(?:上|在)|印出|列印|打印/i,
  /(?<![a-z])(?:e-?mail|dm|forward)(?![a-z])|(?<![a-z])send\s+(?!me(?![a-z]))[a-z]+|(?<![a-z])(?:text|print|message)\s+(?:it|this|that|them|him|her|out)(?![a-z])|(?<![a-z])(?:put|place|move|drop)\s+(?:it|this|that|them|the\s+(?:image|picture))\s+(?:in|into|on)\s+(?:my|the)(?![a-z])/i,
  /每(?:天|日|週|周|星期|個?月|个?月|年|小時|小时|個早上|个早上|天早上|個禮拜|个礼拜)|明天|後天|后天|下週|下周|下個月|下个月|提醒|排程|定時|定时|鬧鐘|闹钟|稍後|稍后|晚點|晚点|待會|待会|下班(?:前|後|后)|(?:早上|上午|中午|下午|晚上|凌晨)\s*[\d一二三四五六七八九十兩两]+\s*(?:點|点)/,
  /(?<![a-z])(?:every\s+(?:day|morning|evening|night|week|month|hour|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|each\s+(?:day|morning|week)|tomorrow|tonight|remind|schedule)(?![a-z])|(?<![a-z])at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm|o'?clock)(?![a-z])/i,
  /天氣|天气|氣溫|气温|股價|股价|匯率|汇率|新聞|新闻|頭條|头条|查一下|查詢|查询|搜尋|搜寻|搜索|(?<![a-z])(?:weather|forecast|stock\s+price|exchange\s+rate|news|headlines?|look\s+up|search\s+for)(?![a-z])/i,
];

function requestWords(text: string): string {
  const { stripped } = intentView(text);
  const head = instructionHead(stripped);
  return head?.kind === 'picture' && head.colon ? head.head : stripped;
}

export function pictureIsWholeJob(text: string, namesConnector: boolean): boolean {
  if (namesConnector || looksLikeFlowRequest(text) || looksLikeWebSearchRequest(text)) return false;
  const words = requestWords(text);
  if (looksLikeToolRequest(words)) return false;
  return !MORE_THAN_A_PICTURE.some((pattern) => hitsLive(pattern, words, undefined, negatedRightBefore));
}

export function chatSendDraws(targetUrl: string, opts: { agent: boolean; temporary: boolean }): boolean {
  if (opts.agent || !targetUrl || isByokTargetUrl(targetUrl)) return false;
  const provider = providerFromUrl(targetUrl);
  if (provider === 'gemini') return true;
  return provider === 'chatgpt' && !opts.temporary;
}

export type ImageProvider = 'gemini' | 'chatgpt';

const NAMES = '(gemini|雙子座|双子座|chat\\s?gpt|gpt|openai|dall[\\s-]?e)(?![a-z0-9])';
const NAMED_WITH_VERB = new RegExp(`(?:使用|改用|用|叫|請|请|找|讓|让|透過|透过|通過|通过|(?<![a-z])(?:using|use|with|via|ask|by)\\s)\\s*${NAMES}`, 'gi');
const NAMED_FIRST = new RegExp(`^\\s*${NAMES}\\s*[:：,，、]?\\s*`, 'i');
const REFUSED = /(?:(?<![要想用何願愿希嘛啥麼么可准需必得能法])不(?:太)?(?:要|想|想要|希望|願意|愿意|可以|准|需要|必)?|(?<=^|[\s，,。.！!？?；;：:、「『"“'（(請请託托萬万你您妳們们就也可先還还都又說说次後后天那])[別别]|勿|禁止|(?<![a-z])(?:(?:don['’]?t|do not|never|not)(?:\s+ever)?(?:\s+(?:want|wish|like|need)(?:\s+you)?)?(?:\s+to)?|without|no need to))\s*(?:再\s*)?(?:使用|用)?\s*$/i;
const STOP_USING = /(?<=^|[,.;!?]\s*|(?<![a-z])(?:please|pls|and|to|just|so|then|i|you|we|must|should|will|can|could|now|also|ok|okay)\s+)(?:avoid|stop)\s*$/i;

function refused(before: string, useWord: string): boolean {
  const refusal = REFUSED.exec(before);
  if (refusal) return !/^NOT\s*$/.test(refusal[0]);
  return /^us(?:e|ing)\s/i.test(useWord) && STOP_USING.test(before);
}

function chosenName(text: string): RegExpExecArray | null {
  for (const match of text.matchAll(NAMED_WITH_VERB)) {
    if (!refused(text.slice(0, match.index), match[0])) return match;
  }
  return NAMED_FIRST.exec(text);
}

function providerNamed(name: string): ImageProvider {
  return /gemini|雙子|双子/i.test(name) ? 'gemini' : 'chatgpt';
}

export interface ImageRequest {
  provider: ImageProvider | null;
  prompt: string;
}

export function parseImageRequest(text: string): ImageRequest | null {
  const match = chosenName(text);
  const prompt = match
    ? `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`.replace(/^[\s,，、:：]+/, '').replace(/\s+/g, ' ').trim()
    : text.trim();
  if (!looksLikeImageRequest(prompt)) return null;
  return { provider: match ? providerNamed(match[1]) : null, prompt };
}

export function imageProviderUrl(provider: ImageProvider | null): string {
  return provider === 'chatgpt' ? PROVIDER_URLS.chatgpt : PROVIDER_URLS.gemini;
}

export function imageRouteFor(
  text: string,
  chatUrl: string,
  opts: { agent: boolean; temporary: boolean },
): ImageRequest | null {
  const request = parseImageRequest(text);
  if (!request) return null;
  const wanted: ImageProvider = request.provider ?? 'gemini';
  const chatProvider = chatUrl && !isByokTargetUrl(chatUrl) ? providerFromUrl(chatUrl) : null;
  if (chatProvider === wanted && chatSendDraws(chatUrl, opts)) return null;
  return request;
}

export function isUntypedBuiltinCommand(id: string): boolean {
  return id === IMAGE_CHAT_FLOW_ID || isDesktopBuiltinFlowId(id);
}
