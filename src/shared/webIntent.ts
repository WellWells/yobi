import { instructionLines, intentView, maskQuoted, negatedBefore } from './intentText';

/**
 * Whether a chat message asks, in so many words, for the web to be searched.
 *
 * The composer's "web" capability is off by default; this is what turns it on for the message
 * that names the act — "上網查", "網頁搜尋", "search the web" — not for one that merely could use
 * fresh facts. A hit spends an agent run, a miss one click on the mode pill, so the table names
 * searching the WEB and nothing broader: "查一下" and "搜尋" alone are as often about the pasted
 * code or the document on screen. Code and quoted lines are material, not intent, and never count;
 * neither does a negated hit ("don't search the web, answer from what you know"), nor web search
 * as a feature or a symptom ("how do I implement web search", "online lookups are slow").
 */

/** Where: the web, the internet, online — Traditional and Simplified. */
const PLACE = '(?:網頁|网页|網路|网络|網上|网上|線上|线上|上網|上网|互聯網|互联网)';
/** What: search, look up, find. */
const ACT = '(?:搜尋|搜索|搜|查詢|查询|查|找)';
/**
 * A verb followed by 到/過/的/了 or 不到/不出 reports a search already done or failed ("網路上找到這篇",
 * "網上查到的說法", "網路上查了半天", "網上查不到"), it does not ask for one. Not when the character
 * starts a word of its own: 到底, 過去, 過年 ("上網查過去三天的股價" is a request). The optional second
 * character keeps backtracking from splitting 搜尋到 into 搜 + 尋到 and slipping past the guard.
 */
const NOT_REPORTED = '(?![尋索詢询]?(?:到(?!底)|[過过](?![去年])|的|了|不[到出]))';

/**
 * "Web search" in Chinese is also a noun: the feature, its speed, its results page. Followed by one
 * of these it is a developer's or a user's remark about the thing, not a request to search. Only
 * the two-character nouns: after a one-character search verb a word like "system" is what to look up.
 */
const NOT_A_TOPIC = '(?!\\s*的?\\s*(?:功能|實作|实作|實現|实现|速度|效能|性能|API|api|介面|接口|模組|模块|元件|组件|引擎|演算法|算法|程式|程序|代碼|代码|服務|服务|系統|系统|框架|套件|外掛|插件|欄|栏|框|頁面|页面|紀錄|记录|歷史|历史|工具))';

const WEB_SEARCH_PHRASES: readonly RegExp[] = [
  // Place, then act: 網頁搜尋, 网络搜索, 上網查, 線上找, 網路上搜尋, 在网上去找.
  new RegExp(`${PLACE}\\s*(?:上\\s*)?(?:[去來来]\\s*)?(?:(?:搜尋|搜索|查詢|查询)${NOT_A_TOPIC}|(?:搜|查|找)(?![尋索詢询]))${NOT_REPORTED}`, 'g'),
  // Act, then place: 搜尋網路, 搜一下网页. Only the search verbs — "查網路" is as often "check the network".
  new RegExp(`(?:搜尋|搜索|搜)(?:一下)?\\s*${PLACE}`, 'g'),
  // "Networked" as the way to search ("search with the network on") — alone it is a device going
  // online or part of a topic (Internet of Things, connected cars; "the internet" is a PLACE above).
  new RegExp(`(?<![物車车互])(?:聯網|联网)\\s*(?:[去來来]\\s*)?(?:${ACT}|看看|看一下)${NOT_REPORTED}`, 'g'),
  // Fact-checking needs sources outside the conversation. A bare search verb stays out (it is as
  // often "search this file"); a search verb aimed at whether something is TRUE is not that.
  /查證|查证|核實|核实|查核|fact[\s-]?check/gi,
  new RegExp(`(?:搜尋|搜索|查詢|查询)${NOT_REPORTED}[^\\n。？?！!]{0,16}?(?:是否正確|是否正确|是否無誤|是否无误|正確無誤|正确无误|是否屬實|是否属实|是不是真的|對不對|对不对)`, 'g'),
  /(?:google|谷歌|估狗)\s*一下/gi,
  // Act, then the place with "on": "look up the reviews online" ("check the network settings" is
  // the network and stays out). Not the user telling what they did ("I used a fix I found online").
  new RegExp(`(?<!(?<![幫帮讓让])我\\s*)(?:查|找|搜)(?:一下|一查|查|找)?\\s*(?:網路|网络|網上|网上)\\s*上?(?<=上)(?![^，,。.!?！？\\n]{0,6}?(?:找到|查到|搜到|看到)(?:的|了))`, 'g'),
  // "Go have a look online" as an order: at a clause start or after who is asked ("I look online every day" is a habit).
  /(?:^|[\s，,。！!？?；;]|幫我|帮我|請|请|你|去|先)(?:上網|上网)\s*(?:去\s*)?(?:看看|看一下|瞧瞧)/g,
  // "Google this person for me": the brand as a verb right after who is asked, not one of its
  // products, nor the company or a noun ("work at Google", "your Google account").
  /(?:幫我|帮我|請|请|你|去|先)\s*(?:google|谷歌|估狗)(?![a-z])(?!\s*(?:docs?|drive|sheets?|slides?|maps?|play|meet|chrome|帳號|账号|帳戶|账户|翻譯|翻译|地圖|地图|雲端|云端|日曆|日历|文件|試算表|简报|簡報|的|上班|工作|面試|面试|實習|实习|應徵|应征|任職|任职|總部|总部|公司|員工|员工|股))/gi,
  // "search for reviews online": the act with the place at its end — not a habit the speaker has
  // ("I search for jobs online every day").
  /(?<!(?<![a-z])(?:i|we|they|he|she)\s+)(?<![a-z])search(?:es|ing)?\s+for\s+[^.?!\n]{1,40}?\s+online(?![a-z])/gi,
  // "web search" the noun counts only when one is asked for ("do a web search"), not when the
  // feature is discussed ("add web search to my app", "the web search results page").
  /(?<![a-z])(?:do|run|perform|try|make|start)\s+(?:a\s+|an\s+|some\s+)?(?:quick\s+)?(?:web|internet|online)\s+search(?:es)?(?![a-z])/gi,
  /(?<![a-z])search(?:es|ing)?\s+(?:the\s+)?(?:web|internet|online)(?![a-z])/gi,
  /(?<![a-z])(?:google|googling)\s+(?:it|this|that)(?![a-z])/gi,
  /(?<![a-z])look\s+(?:it|this|that)\s+up\s+online(?![a-z])/gi,
  /(?<![a-z])browse\s+the\s+web(?![a-z])/gi,
];

/**
 * A hit inside quotes reports someone's words (what tone is "just search online" in what he
 * said?), so quoted text is masked before matching.
 */
export function looksLikeWebSearchRequest(text: string): boolean {
  // A long paste is read where the instruction sits, like every other detector.
  const haystack = maskQuoted(instructionLines(intentView(text).stripped));
  if (!haystack) return false;
  return WEB_SEARCH_PHRASES.some((pattern) =>
    [...haystack.matchAll(pattern)].some((match) => !negatedBefore(haystack, match.index ?? 0)));
}

/**
 * Whether a send turns web on by itself. Never in a conversation the user switched web off in:
 * the user's own switch outranks a keyword (a conversation turned off never goes online), and
 * turning it back on would erase that choice for good. Nothing to turn on when it is on already.
 */
export function autoEnablesWeb(text: string, state: { web: boolean; webOff: boolean }): boolean {
  if (state.web || state.webOff) return false;
  return looksLikeWebSearchRequest(text);
}
