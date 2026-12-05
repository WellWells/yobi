import { instructionLines, intentView, negatedBefore, splitInstructionHead } from './intentText';

const BUILD_VERBS: readonly RegExp[] = [
  /建立|新增|新建|創建|创建|做一個|做一个|做個|做个|幫我設定|帮我设定|帮我设置|設定一個|设定一个|設置一個|设置一个|設一個|设一个|弄一個|弄一个|生成一個|生成一个|產生一個|产生一个|建一個|建一个|搞一個|搞一个/g,
  /(?<![a-z])(?:create|build|make|set ?up|automate|schedule)(?![a-z])/gi,
];

const WEAK_BUILD_VERBS: readonly RegExp[] = [
  /寫一個|写一个|寫個|写个|要一個|要一个/g,
  /(?<![a-z])(?:(?:i|we)\s+(?:want|need)|write)\s+an?(?![a-z])/gi,
];

const EDIT_VERBS: readonly RegExp[] = [
  /修改|改成|改為|改为|改用|改傳|改传|改推|改寄|改送|改到|改一下|改掉|調整|调整|編輯|编辑|換成|换成|加上|拿掉|刪掉|删掉|刪除|删除|移除|停用|啟用|启用|暫停(?!一下)|暂停(?!一下)/g,
  /(?<![a-z])(?:change|edit|modify|adjust|tweak|delete|disable|pause)(?![a-z])/gi,
];

const ZH_ARTIFACT = '[^，,。.！!？?；;\\n]{0,4}?(?:菜單|菜单|食譜|食谱|計畫|计划|計劃|規劃|规划|預算|预算|表格|清單|清单|課表|课表|行程表|日記|日记|待辦|待办)(?!通知|提醒|推播|推送)';
const EN_ARTIFACT = '(?:\\s+[\\w:-]+){0,2}?\\s+(?:meal|plan|planner|menu|summary|summaries|routine|agenda|template|tracker|journal|standup|meeting|workout|budget|diet|recap)s?(?![a-z])(?!\\s+(?:reminders?|notifications?|alerts?)(?![a-z]))';

const DELIVERY = /傳到|传到|推到|推播到|寄到|寄給|寄给|傳給|传给|發到|发到|送到|(?<![a-z])(?:sent|send|post(?:ed)?|deliver(?:ed)?|push(?:ed)?)\s+(?:it\s+|them\s+)?to\s+(?:me|my|telegram|slack|line|discord|e-?mail)(?![a-z])/i;

const HABIT = /習慣|习惯|(?<![a-z])habits?(?![a-z])/i;

const FLOW_NOUNS_ZH = /流程(?![圖图表]|文件|說明|说明|規範|规范|的?\s*(?:SOP|sop|段落|章節|章节|部分|文字|內容|内容))|自動化(?![的地測测])|自动化(?![的地测])|排程|定時任務|定时任务/;
const FLOW_NOUNS_EN = /(?<![a-z])(?:flow|workflow|automation)s?(?![a-z])(?!\s*-?\s*(?:charts?|diagrams?|testing|tests?|scripts?|sections?|paragraphs?|parts?|of)(?![a-z]))/i;

const ZH_SCHEDULE = '(?:每天|每日|每週|每周|每星期|每小時|每小时|每分鐘|每分钟|每月|每隔|每晚|自動執行|自动执行|定時|定时|定期)';
const EN_SCHEDULE = '(?<![a-z])(?:every (?:day|morning|hour|minute|week|month)|daily|hourly|weekly|monthly|each morning)(?![a-z])';
const SCHEDULE_CUES: readonly RegExp[] = [
  new RegExp(`${ZH_SCHEDULE}(?!${ZH_ARTIFACT})`),
  new RegExp(`${EN_SCHEDULE}(?!${EN_ARTIFACT})`, 'i'),
];
const ANY_SCHEDULE: readonly RegExp[] = [new RegExp(ZH_SCHEDULE), new RegExp(EN_SCHEDULE, 'i')];

const OTHER_TOOLING = /(?<![a-z])(?:ci|github actions?|cron|crontab|jenkins|pipeline|ya?ml|python|javascript|typescript|react|node|bash|powershell|nas|excel|spreadsheet|formula|script|testing|flow\s*-?\s*charts?|diagrams?)(?![a-z])|腳本|脚本|程式碼|代码|試算表|试算表|公式|測試|测试|流程圖|流程图/i;

const HOW_OBJECT = '\\s*(?:才能?|才可以|可以|能|要|去|來|来)?\\s*(?:建|做|弄|設|设|用|寫|写|新增|創|创|開|开|讓|让|排|安排|自動|自动|製作|制作|搞|加|改|修|調|调|編|编|刪|删|停|暫|暂|換|换|移|關|关|操作|使用|跑|執行|执行|啟|启|定|辦|办|處理|处理|重新|恢復|恢复|$|[？?嗎吗呢，,。])';

const HOW_TO: readonly RegExp[] = [
  new RegExp(`(?:如何|怎麼(?![樣样])|怎么(?![样樣])|怎樣|怎样)${HOW_OBJECT}|(?:怎麼樣|怎么样)\\s*(?:才能?|才可以|可以|能)|什麼是|什么是|甚麼是|是什麼意思|是什么意思|教我(?:建|做|設|设|弄|用)|的(?:教學|教学)|(?:教學|教学)\\s*(?:[嗎吗呢?？。]|$)|(?:說明|说明|介紹|介绍)(?:一下)?[^，,。.！!？?]{0,12}?(?:步驟|步骤|方法|作法|做法|用法)`),
  /(?<![a-z])(?:how\s+(?:do|does|can|could|would|should|might)\s+(?:i|you|we|one|people)|(?<!(?:explains|shows|tells|teaches)\s+(?:\w+\s+)?)how\s+to|what(?:'s|\s+is|\s+are)\s+(?:an?|the\s+best\s+way)|explain\s+(?:to\s+me\s+)?(?:how|what|the\s+steps)|is\s+it\s+possible|what\s+does)(?![a-z])/i,
];

const DIRECT_BUILD: readonly RegExp[] = [
  /(?:幫我|帮我|請你|请你|麻煩|麻烦)\s*(?:建立|新增|新建|創建|创建|做一個|做一个|做個|做个|設定|设定|设置|設一個|设一个|弄一個|弄一个|建一個|建一个|搞一個|搞一个)/g,
];
const CLAUSE = /[，,。.！!？?；;\n]/;

function asksHowTo(scope: string): boolean {
  const clauses = scope.split(CLAUSE);
  const how = clauses.filter((clause) => matchesAny(HOW_TO, clause));
  if (how.length === 0) return false;
  return !clauses.some((clause) => !how.includes(clause) && hasUnnegated(DIRECT_BUILD, clause));
}

function hasUnnegated(patterns: readonly RegExp[], text: string): boolean {
  return patterns.some((pattern) => [...text.matchAll(pattern)].some((match) => !negatedBefore(text, match.index ?? 0)));
}

function matchesAny(patterns: readonly RegExp[], text: string): boolean {
  return patterns.some((pattern) => pattern.test(text));
}

function namesFlow(text: string): boolean {
  return FLOW_NOUNS_ZH.test(text) || (!OTHER_TOOLING.test(text) && FLOW_NOUNS_EN.test(text));
}

function hasScheduleCue(text: string): boolean {
  if (OTHER_TOOLING.test(text) || (HABIT.test(text) && !namesFlow(text))) return false;
  return matchesAny(SCHEDULE_CUES, text) || (DELIVERY.test(text) && matchesAny(ANY_SCHEDULE, text));
}

const EDIT_QUESTION = /[?？嗎吗]|能不能|可不可以|會不會|会不会|影響|影响|為什麼|为什么|為何|为何|被(?:停用|暫停|暂停|刪除|删除|啟用|启用)|(?<![a-z])(?:can|could|may|should)\s+(?:i|we)(?![a-z])|(?<![a-z])(?:what\s+happens|why|is\s+it\s+possible)(?![a-z])/i;
const ASKS_SOMEONE = /幫我|帮我|幫忙|帮忙|請(?!問)|请(?!问)|麻煩|麻烦|替我|(?<![a-z])(?:please|can\s+you|could\s+you|would\s+you|will\s+you)(?![a-z])/i;

function editsFlow(scope: string): boolean {
  if (EDIT_QUESTION.test(scope) && !ASKS_SOMEONE.test(scope)) return false;
  return scope.split(CLAUSE).some((clause) => namesFlow(clause) && hasUnnegated(EDIT_VERBS, clause));
}

const MATERIAL_HEAD = /翻譯|翻译|翻成|譯成|译成|改寫|改写|潤飾|润饰|潤稿|润稿|校對|校对|摘要|總結|总结|整理|解釋|解释|分析|下面|下方|以下|如下|這篇|这篇|這段|这段|這句|这句|文章|內容|内容|原文|句子|(?<![a-z])(?:translate|rewrite|proofread|paraphrase|summari[sz]e|explain|analy[sz]e|following|below|article|text|passage|sentence)(?![a-z])/i;

function asksToAct(text: string): boolean {
  return hasUnnegated(BUILD_VERBS, text) || hasUnnegated(WEAK_BUILD_VERBS, text) || hasUnnegated(EDIT_VERBS, text);
}

function readableScope(text: string): string {
  const lines = instructionLines(intentView(text).stripped);
  const split = splitInstructionHead(lines);
  if (split?.byColon && !asksToAct(split.head) && MATERIAL_HEAD.test(split.head)) return split.head;
  return lines;
}

export function looksLikeFlowRequest(text: string): boolean {
  const scope = readableScope(text);
  if (!scope || asksHowTo(scope)) return false;
  const flow = namesFlow(scope);
  if (hasUnnegated(BUILD_VERBS, scope) && (flow || hasScheduleCue(scope))) return true;
  if (flow && hasUnnegated(WEAK_BUILD_VERBS, scope) && hasScheduleCue(scope)) return true;
  return editsFlow(scope);
}
