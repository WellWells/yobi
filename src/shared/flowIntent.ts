import { instructionLines, intentView, negatedBefore, splitInstructionHead } from './intentText';

/**
 * Whether a chat message asks for a flow to be BUILT, not for a one-off task or an explanation.
 *
 * Two signals are required: a build verb and a repetition or automation cue. Either alone is usually
 * about something else, and a false positive spends a full agent run on a passing question — so
 * whenever the words could be about something other than a Yobi flow (a flow chart, a weekly meal
 * plan, a CI workflow, a refusal, a pasted text), the answer is no.
 */

const BUILD_VERBS: readonly RegExp[] = [
  /建立|新增|新建|創建|创建|做一個|做一个|做個|做个|幫我設定|帮我设定|帮我设置|設定一個|设定一个|設置一個|设置一个|設一個|设一个|弄一個|弄一个|生成一個|生成一个|產生一個|产生一个|建一個|建一个|搞一個|搞一个/g,
  /(?<![a-z])(?:create|build|make|set ?up|automate|schedule)(?![a-z])/gi,
];

/**
 * Everyday verbs that build only next to the flow itself, never a schedule word: "every day I write a
 * paragraph" and "every day I want a moment alone" are prose.
 */
const WEAK_BUILD_VERBS: readonly RegExp[] = [
  /寫一個|写一个|寫個|写个|要一個|要一个/g,
  /(?<![a-z])(?:(?:i|we)\s+(?:want|need)|write)\s+an?(?![a-z])/gi,
];

/**
 * An edit verb counts only next to a flow noun, never a schedule word: "change" alone shows up in
 * too many unrelated requests. No "update" (asking whether a flow was updated is not a request to
 * change it) and no "switch" ("switch the CI workflow to node 22").
 */
const EDIT_VERBS: readonly RegExp[] = [
  /修改|改成|改為|改为|改用|改傳|改传|改推|改寄|改送|改到|改一下|改掉|調整|调整|編輯|编辑|換成|换成|加上|拿掉|刪掉|删掉|刪除|删除|移除|停用|啟用|启用|暫停(?!一下)|暂停(?!一下)/g,
  /(?<![a-z])(?:change|edit|modify|adjust|tweak|delete|disable|pause)(?![a-z])/gi,
];

/**
 * A one-off thing named after its period: a daily menu, a weekly study plan, a daily expense sheet.
 * Not when a reminder or a notification about it is what repeats: "a daily budget notification",
 * "a daily standup reminder".
 */
const ZH_ARTIFACT = '[^，,。.！!？?；;\\n]{0,4}?(?:菜單|菜单|食譜|食谱|計畫|计划|計劃|規劃|规划|預算|预算|表格|清單|清单|課表|课表|行程表|日記|日记|待辦|待办)(?!通知|提醒|推播|推送)';
const EN_ARTIFACT = '(?:\\s+[\\w:-]+){0,2}?\\s+(?:meal|plan|planner|menu|summary|summaries|routine|agenda|template|tracker|journal|standup|meeting|workout|budget|diet|recap)s?(?![a-z])(?!\\s+(?:reminders?|notifications?|alerts?)(?![a-z]))';

/** Where the result is sent: a one-off artifact is not delivered anywhere, a scheduled one is. */
const DELIVERY = /傳到|传到|推到|推播到|寄到|寄給|寄给|傳給|传给|發到|发到|送到|(?<![a-z])(?:sent|send|post(?:ed)?|deliver(?:ed)?|push(?:ed)?)\s+(?:it\s+|them\s+)?to\s+(?:me|my|telegram|slack|line|discord|e-?mail)(?![a-z])/i;

/** A habit is the user's own routine, not something Yobi runs: "build a relaxing bedtime habit". */
const HABIT = /習慣|习惯|(?<![a-z])habits?(?![a-z])/i;

/**
 * The flow itself — not a flow chart, a process document, test automation, a part of a document
 * (the expense process SOP, a paragraph about the process, the workflow section) or the flow of a
 * text.
 */
const FLOW_NOUNS_ZH = /流程(?![圖图表]|文件|說明|说明|規範|规范|的?\s*(?:SOP|sop|段落|章節|章节|部分|文字|內容|内容))|自動化(?![的地測测])|自动化(?![的地测])|排程|定時任務|定时任务/;
const FLOW_NOUNS_EN = /(?<![a-z])(?:flow|workflow|automation)s?(?![a-z])(?!\s*-?\s*(?:charts?|diagrams?|testing|tests?|scripts?|sections?|paragraphs?|parts?|of)(?![a-z]))/i;

const ZH_SCHEDULE = '(?:每天|每日|每週|每周|每星期|每小時|每小时|每分鐘|每分钟|每月|每隔|每晚|自動執行|自动执行|定時|定时|定期)';
const EN_SCHEDULE = '(?<![a-z])(?:every (?:day|morning|hour|minute|week|month)|daily|hourly|weekly|monthly|each morning)(?![a-z])';
const SCHEDULE_CUES: readonly RegExp[] = [
  new RegExp(`${ZH_SCHEDULE}(?!${ZH_ARTIFACT})`),
  new RegExp(`${EN_SCHEDULE}(?!${EN_ARTIFACT})`, 'i'),
];
/** A schedule word, artifact or not: with a delivery target, even "a daily summary sent to Telegram" repeats. */
const ANY_SCHEDULE: readonly RegExp[] = [new RegExp(ZH_SCHEDULE), new RegExp(EN_SCHEDULE, 'i')];

/**
 * A developer's, a spreadsheet's or a diagram's schedule, not a Yobi flow: a GitHub Actions
 * workflow, a cron job, an Excel formula, a flow chart of every daily step. With one of these,
 * only the Chinese flow noun (not its "flow chart" compound) still counts.
 */
const OTHER_TOOLING = /(?<![a-z])(?:ci|github actions?|cron|crontab|jenkins|pipeline|ya?ml|python|javascript|typescript|react|node|bash|powershell|nas|excel|spreadsheet|formula|script|testing|flow\s*-?\s*charts?|diagrams?)(?![a-z])|腳本|脚本|程式碼|代码|試算表|试算表|公式|測試|测试|流程圖|流程图/i;

/**
 * What a how-to word asks about when the question is about building: making, setting, using.
 * "Remind me every day how to stay healthy" and "tell me the fastest way to commute" are the flow's
 * own task, not a question.
 */
const HOW_OBJECT = '\\s*(?:才能?|才可以|可以|能|要|去|來|来)?\\s*(?:建|做|弄|設|设|用|寫|写|新增|創|创|開|开|讓|让|排|安排|自動|自动|製作|制作|搞|加|改|修|調|调|編|编|刪|删|停|暫|暂|換|换|移|關|关|操作|使用|跑|執行|执行|啟|启|定|辦|办|處理|处理|重新|恢復|恢复|$|[？?嗎吗呢，,。])';

/**
 * A question ABOUT building ("how do I create a flow", "can you teach me how to build…"), wherever
 * it sits. "Teach me" and "explain" count only when they ask how ("teach me how…", "explain the
 * steps", "explain how"): a flow may well teach or explain something every morning.
 */
const HOW_TO: readonly RegExp[] = [
  // No `\b` on the CJK side: it is an ASCII word boundary and never matches between CJK characters.
  // "How is it" asks about a state ("how is the weather"), so it is not a how-to.
  new RegExp(`(?:如何|怎麼(?![樣样])|怎么(?![样樣])|怎樣|怎样)${HOW_OBJECT}|(?:怎麼樣|怎么样)\\s*(?:才能?|才可以|可以|能)|什麼是|什么是|甚麼是|是什麼意思|是什么意思|教我(?:建|做|設|设|弄|用)|的(?:教學|教学)|(?:教學|教学)\\s*(?:[嗎吗呢?？。]|$)|(?:說明|说明|介紹|介绍)(?:一下)?[^，,。.！!？?]{0,12}?(?:步驟|步骤|方法|作法|做法|用法)`),
  /(?<![a-z])(?:how\s+(?:do|does|can|could|would|should|might)\s+(?:i|you|we|one|people)|(?<!(?:explains|shows|tells|teaches)\s+(?:\w+\s+)?)how\s+to|what(?:'s|\s+is|\s+are)\s+(?:an?|the\s+best\s+way)|explain\s+(?:to\s+me\s+)?(?:how|what|the\s+steps)|is\s+it\s+possible|what\s+does)(?![a-z])/i,
];

/**
 * An order to build in a clause of its own: "I don't know how to set it up, build me one…" asks
 * for the flow, the how-to word in the other clause only says why.
 */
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

/** A verb that is not refused in its own clause ("don't create a flow, just …"). */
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

/**
 * A question about flows rather than a request to change one: Can I pause a flow? Does pausing a
 * flow affect its schedule? Why was my flow disabled? What happens if I delete a flow? Asking
 * someone to do it ("help me…", "could you delete…", "can you…") is a request.
 */
const EDIT_QUESTION = /[?？嗎吗]|能不能|可不可以|會不會|会不会|影響|影响|為什麼|为什么|為何|为何|被(?:停用|暫停|暂停|刪除|删除|啟用|启用)|(?<![a-z])(?:can|could|may|should)\s+(?:i|we)(?![a-z])|(?<![a-z])(?:what\s+happens|why|is\s+it\s+possible)(?![a-z])/i;
const ASKS_SOMEONE = /幫我|帮我|幫忙|帮忙|請(?!問)|请(?!问)|麻煩|麻烦|替我|(?<![a-z])(?:please|can\s+you|could\s+you|would\s+you|will\s+you)(?![a-z])/i;

/** An edit verb and the flow noun in the same clause: "hold on, I don't get this flow" edits nothing. */
function editsFlow(scope: string): boolean {
  if (EDIT_QUESTION.test(scope) && !ASKS_SOMEONE.test(scope)) return false;
  return scope.split(CLAUSE).some((clause) => namesFlow(clause) && hasUnnegated(EDIT_VERBS, clause));
}

/** A colon head that introduces material to work on, not a label in front of the request. */
const MATERIAL_HEAD = /翻譯|翻译|翻成|譯成|译成|改寫|改写|潤飾|润饰|潤稿|润稿|校對|校对|摘要|總結|总结|整理|解釋|解释|分析|下面|下方|以下|如下|這篇|这篇|這段|这段|這句|这句|文章|內容|内容|原文|句子|(?<![a-z])(?:translate|rewrite|proofread|paraphrase|summari[sz]e|explain|analy[sz]e|following|below|article|text|passage|sentence)(?![a-z])/i;

function asksToAct(text: string): boolean {
  return hasUnnegated(BUILD_VERBS, text) || hasUnnegated(WEAK_BUILD_VERBS, text) || hasUnnegated(EDIT_VERBS, text);
}

/**
 * The words the intent is read from. A long text is read at its ends only; "Translate: <text>" or
 * "Here is an article: <text>" — an opening ending at a colon that introduces material and asks for
 * nothing about flows — is read alone, and what follows it is material. A label in front of the
 * request ("Yobi:", "Requirement:", "TODO:") introduces nothing, so the request after it is still
 * read.
 */
function readableScope(text: string): string {
  const lines = instructionLines(intentView(text).stripped);
  const split = splitInstructionHead(lines);
  if (split?.byColon && !asksToAct(split.head) && MATERIAL_HEAD.test(split.head)) return split.head;
  return lines;
}

/** A request to build a flow, or to change one the user already has — both are agent work. */
export function looksLikeFlowRequest(text: string): boolean {
  const scope = readableScope(text);
  if (!scope || asksHowTo(scope)) return false;
  const flow = namesFlow(scope);
  if (hasUnnegated(BUILD_VERBS, scope) && (flow || hasScheduleCue(scope))) return true;
  // A weak verb ("write a", "I want a") builds only a flow that repeats: "I want a smoother workflow" is advice.
  if (flow && hasUnnegated(WEAK_BUILD_VERBS, scope) && hasScheduleCue(scope)) return true;
  return editsFlow(scope);
}
