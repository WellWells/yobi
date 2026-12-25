import { intentView, maskQuoted, normalizeIntentText, splitInstructionHead } from '../../shared/intentText';
import { COLON_END, POINTS_BACK, POINTS_ON, TRANSFORM } from './textWork';

const SUBJECT_ZH = '[\\p{L}\\p{N}·]{0,8}?';
const SUBJECT_EN = "(?:(?:the\\s+)?user\\s+|[\\p{L}'-]+\\s+(?:[\\p{L}'-]+\\s+)?)?";

const ASKED_ZH = new RegExp(`^(?!.{0,8}(?:需要|常|每天|每週|每周|工作))(${SUBJECT_ZH})(?:曾經?|曾经?|剛剛|刚刚|剛才|刚才|剛|刚|正在|最近|有)?(?:(?:想要?|希望)?(?:查詢|查询|詢問|询问|查找|搜尋|搜寻|搜索|請求|请求|要求|問了|问了|查了|搜了)|(?:想要?|希望)(?:知道|了解|瞭解|認識|认识|查|問|问))`, 'u');
const ASKED_EN = new RegExp(`^(${SUBJECT_EN})(?:(?:has|had|have|is|was|just|recently|also)\\s+)*(?:ask(?:ed|s|ing)|[ie]nquir(?:ed|es|ing)|request(?:ed|s|ing)|look(?:ed|s|ing)\\s+up|searched|quer(?:ied|ies|ying)|want(?:s|ed)?\\s+to\\s+(?:know|find\\s+out))(?![a-z])`, 'iu');
const MADE_ZH = new RegExp(`^${SUBJECT_ZH}(?:曾|剛|刚|剛剛|刚刚)?(?:撰?寫|撰?写|創作|创作|製作|制作|畫|画|做|翻譯|翻译|生成|產生|产生|列出|計算|计算)了`, 'u');
const MADE_EN = new RegExp(`^${SUBJECT_EN}(?:(?:has|had|have|just|recently)\\s+)*(?:wrote|written|composed|created|generated|drafted|translated|calculated)(?![a-z])`, 'iu');
const MADE_WORD = /(?:寫|写|作|做|畫|画|翻譯|翻译|生成|產生|产生|列出|計算|计算)(?:了|過|过|完|好)|(?<![a-z])(?:wrote|written|composed|created|generated|drafted|translated|calculated)(?![a-z])/i;
const TASTE_ZH = new RegExp(`^${SUBJECT_ZH}(?:很|非常|最|特別|特别)?(?:喜歡|喜欢|喜愛|喜爱|熱愛|热爱|愛好|爱好|偏好|偏愛|偏爱|關注|关注|關心|关心)|(?:對|对).{1,40}(?:感|有)(?:很大的?|濃厚的?|浓厚的?)?(?:興趣|兴趣)`, 'u');
const TASTE_EN = new RegExp(`^${SUBJECT_EN}(?:(?:is|really|also)\\s+)*(?:likes?|loves?|enjoys?|prefers?|follows?|fond\\s+of|interested\\s+in)(?![a-z])`, 'iu');
const TASTE_WORD = /[愛爱]|喜歡|喜欢|偏好|興趣|兴趣|關注|关注|關心|关心|(?<![a-z])(?:lik(?:e|es|ed|ing)|lov(?:e|es|ed|ing)|enjoy(?:s|ed|ing)?|prefer(?:s|red|ence)?|interest(?:ed|s)?|follow(?:s|ed|ing)?|favou?rites?|fan)(?![a-z])/i;
const ABOUT_ANSWERS = /回答|回覆|回复|答案|語氣|语气|格式|條列|条列|(?<![a-z])(?:answers?|repl(?:y|ies)|responses?|tone|format)(?![a-z])/i;
const RIDE = /[搭乘]|前往|往返|來回|来回|通勤|(?<![a-z])(?:tak(?:e|es|ing)|travel(?:s|l?ing)?|commut(?:e|es|ing)|rid(?:e|es|ing))(?![a-z])/i;
const PLAN_OR_HABIT = /預計|预计|預定|预定|打算|計畫|计划|計劃|準備|准备|即將|即将|[將将想要常]|習慣|习惯|定期|每[天週周日月]|(?<![a-z])(?:plans?|planning|will|going\s+to|intends?|wants?|often|usually|regularly|frequently|every)(?![a-z])/i;
const ASKS_THE_WAY = /要(?:多久|多少|幾|几|怎|如何|花|坐|轉|转|搭)|需要|(?:怎麼|怎么|怎樣|怎样|如何|可以)(?:去|到)/g;
const SAYS_THEY_GO = /[要去玩常]|每[天週周日月逢個个]|想[搭坐]|上班|上學|上学|出差|旅[行遊游]|通勤|預計|预计|打算|準備|准备|計畫|计划|計劃|習慣|习惯|(?<![a-z])(?:going|flying|driving|moving|travell?ing|trip|commut(?:e|ing)|plan(?:s|ning)?|every|often|usually)(?![a-z])/i;
const GOES_BACK = /(?:^|[，,。：:！!？?\s我們们後后天日末晚早午晨秋夕假年節节期月班課课學学趕赶搭坐車车再就都會会能才先一二三四五]|(?<!斗)六)回(?![答覆复程來来])/;
const DEFINES = /^(?:(?:an?|the)\s+)?([^，,。:：]{1,40}?)\s*(?:是|(?<![a-z])(?:is|are|was|were)(?![a-z]))/i;
const ASKS_WHAT_BEFORE = /(?:解釋|解释|說明|说明|介紹|介绍|什麼是|什么是|何謂|何谓|(?<![a-z])(?:explain|define|describe|(?:what|who)(?:['’]s|\s+(?:is|are|was|were))))\s*(?:一下|(?:an?|the)\s)?\s*$/i;
const ASKS_WHAT_AFTER = /^\s*(?:是(?:什麼|什么|啥|誰|谁)|的(?:意思|定義|定义)|(?:mean(?:s|ing)|definition)(?![a-z]))/i;
const INSTRUCTION_FACT = /^(?:(?:請|请)(?![^，,。]{0,4}假)(?![客教益了])|(?:幫|帮)(?:我|忙)|麻煩|麻烦|(?:please|can\s+you|could\s+you|help\s+me)(?![a-z]))/i;

const ASKING = /(?:幫|帮|給|给|替|教|告訴|告诉|跟|對|对|讓|让|為|为)我(?![們们的在家])|我(?:想要?|要(?!求)|需要|可以|能不能|該|该|應該|应该)|(?<![a-z])(?:give|tell|show|help|teach|let|send|find|write|get|make|draw|explain)\s+(?:to\s+)?me(?![a-z])|(?<![a-z])(?:can|could|should|may|do|would)\s+i(?![a-z])|(?<![a-z])i\s+(?:want|need|would\s+like)(?![a-z])|(?<![a-z])i['’]d\s+like(?![a-z])/gi;
const FIRST_PERSON = /[我咱俺]|本人|(?<![a-z])(?:i|me|my|mine|we|us|our|ours)(?![a-z])/i;
const PEOPLE = /爸|媽|妈|父親|父亲|母親|母亲|父母|兒子|儿子|女兒|女儿|孩子|小孩|寶寶|宝宝|老公|老婆|丈夫|妻子|太太|男友|女友|男朋友|女朋友|哥哥|姊姊|姐姐|弟弟|妹妹|爺爺|爷爷|奶奶|外公|外婆|阿公|阿嬤|老闆|老板|主管|同事|室友|(?<![a-z])(?:moms?|mums?|dads?|mother|father|parents?|sons?|daughters?|kids?|child(?:ren)?|baby|wife|husband|partner|girlfriend|boyfriend|brothers?|sisters?|grand(?:ma|pa|mother|father)|boss|coworkers?|colleagues?|roommates?)(?![a-z])/i;
const LASTING = /一律|每次|都用|總是|总是|(?<![點点分時时號号日月半班課课飯饭餐\d]\s*)以[後后]|(?:用|以)[^，,。]{0,10}(?:回答|回覆|回复)|(?:回答|回覆|回复)[^，,。]{0,6}(?:用|要|請|请|別|别|短|長|长)|(?<![a-z])(?:always|never|every\s+time|from\s+now\s+on|(?:answer|reply|respond)\s+(?:in|with|using))(?![a-z])/i;

const LOOKUP = /[?？嗎吗呢]\s*$|下一班|下班[車车]|[末首]班|班次|時刻|时刻|匯率|汇率|股價|股价|天氣|天气|氣溫|气温|[價价]格|多少|(?<![好十百千這这前後后過过])[幾几](?:[點点個个號号班分元塊块歲岁度時时]|小[時时]|公里)|怎|如何|什麼|什么|哪|(?<![a-z])(?:next|last|first)\s+(?:train|bus|metro|flight)|(?<![a-z])(?:weather|price|rate|how|what|when|where|which|who)(?![a-z])/i;
const LOOKUP_EXTRA_CHARS = 8;

function tellsAboutUser(words: string): boolean {
  return FIRST_PERSON.test(words.replace(ASKING, ' ')) || PEOPLE.test(words);
}

function quotedIn(plain: string, masked: string): string {
  return plain.split('').filter((char, i) => masked[i] !== char).join('');
}

function squeezed(text: string): string {
  return text.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
}

function instructionOnText(words: string): string | null {
  const lines = words.split('\n').map((line) => line.trim()).filter(Boolean);
  const first = lines[0] ?? '';
  const last = lines[lines.length - 1] ?? '';
  if (lines.length > 1) {
    if (TRANSFORM.test(first) && (COLON_END.test(first) || POINTS_ON.test(first))) return first;
    if (TRANSFORM.test(last) && POINTS_BACK.test(last)) return last;
  }
  const split = splitInstructionHead(words);
  return split?.byColon && TRANSFORM.test(split.head) ? split.head : null;
}

const SHARED_ZH = /(?=(\p{Script=Han}{2}))/gu;
const SHARED_EN = /[a-z]{4,}/g;

function sharesWord(fact: string, words: string): boolean {
  const said = words.toLowerCase();
  const text = fact.toLowerCase();
  return [...text.matchAll(SHARED_ZH)].some((match) => said.includes(match[1])) || (text.match(SHARED_EN) ?? []).some((word) => said.includes(word.replace(/s$/, '')));
}

const EMPTY_HAN = new Set('的是一在有了和與与對对不這这那個个也就都很要會会可以為为人上下大小中到說说用');

function sharesSubject(fact: string, words: string): boolean {
  if (sharesWord(fact, words)) return true;
  const said = new Set(words.match(/\p{Script=Han}/gu) ?? []);
  const shared = new Set((fact.match(/\p{Script=Han}/gu) ?? []).filter((char) => said.has(char) && !EMPTY_HAN.has(char)));
  return shared.size >= 2;
}

function answersWhatItIs(fact: string, words: string): boolean {
  const subject = DEFINES.exec(fact)?.[1]?.trim().toLowerCase();
  if (!subject) return false;
  const said = words.toLowerCase();
  const at = said.indexOf(subject);
  if (at === -1) return false;
  return ASKS_WHAT_BEFORE.test(said.slice(0, at)) || ASKS_WHAT_AFTER.test(said.slice(at + subject.length));
}

function copiesLookup(fact: string, words: string): boolean {
  const [kept, said] = [squeezed(fact), squeezed(words)];
  return said.length >= 4 && LOOKUP.test(words) && kept.includes(said) && kept.length <= said.length + LOOKUP_EXTRA_CHARS;
}

const NEGATED = /[不沒没別别無无非]|(?<![a-z])(?:not|no|never|none|without|(?:do|does|can|is|are)n['’]?t|cannot|hates?|dislikes?|avoids?)(?![a-z])/i;

function restatesAnswer(fact: string, answer: string): boolean {
  if (NEGATED.test(answer) && !NEGATED.test(fact)) return false;
  const said = fact.toLowerCase();
  const han = (answer.match(/\p{Script=Han}/gu) ?? []).filter((char) => !EMPTY_HAN.has(char));
  const latin = answer.toLowerCase().match(/[a-z]{3,}/g) ?? [];
  return han.length + latin.length > 0 && han.every((char) => said.includes(char)) && latin.every((word) => word === 'and' || said.includes(word));
}

function reportsRequest(fact: string, words: string): boolean {
  if (INSTRUCTION_FACT.test(fact) || answersWhatItIs(fact, words) || copiesLookup(fact, words)) return true;
  if (TASTE_ZH.test(fact) || TASTE_EN.test(fact)) return !TASTE_WORD.test(words) && !ABOUT_ANSWERS.test(fact) && sharesSubject(fact, words);
  if (RIDE.test(fact) && PLAN_OR_HABIT.test(fact)) {
    const told = words.replace(ASKS_THE_WAY, ' ');
    return !SAYS_THEY_GO.test(told) && !GOES_BACK.test(told) && sharesSubject(fact, words);
  }
  if (MADE_ZH.test(fact) || MADE_EN.test(fact)) return !MADE_WORD.test(words) && sharesWord(fact, words);
  const asked = ASKED_ZH.exec(fact) ?? ASKED_EN.exec(fact);
  if (!asked) return false;
  const typedByUser = (asked[1] ?? '').trim() !== '' && squeezed(words).includes(squeezed(asked[0]));
  return !typedByUser;
}

export function requestEcho(fact: string, userText: string, answers: readonly string[] = []): boolean {
  const plain = intentView(userText).stripped;
  const words = maskQuoted(plain);
  const said = normalizeIntentText(fact).trim();
  const instruction = instructionOnText(words);
  const own = instruction ?? words;
  const onText = instruction !== null || (TRANSFORM.test(words) && tellsAboutUser(quotedIn(plain, words)));
  if (onText && sharesSubject(said, plain) && !sharesSubject(said, own)) return true;
  if (tellsAboutUser(own) || LASTING.test(own)) return false;
  if (instruction !== null) return true;
  if (PEOPLE.test(said)) return false;
  const reports = ASKED_ZH.test(said) || ASKED_EN.test(said);
  if (!reports && answers.some((answer) => !LOOKUP.test(answer) && restatesAnswer(said, answer))) return false;
  return reportsRequest(said, words);
}
