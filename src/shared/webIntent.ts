import { instructionLines, intentView, maskQuoted, negatedBefore } from './intentText';

const PLACE = '(?:網頁|网页|網路|网络|網上|网上|線上|线上|上網|上网|互聯網|互联网)';
const ACT = '(?:搜尋|搜索|搜|查詢|查询|查|找)';
const NOT_REPORTED = '(?![尋索詢询]?(?:到(?!底)|[過过](?![去年])|的|了|不[到出]))';

const NOT_A_TOPIC = '(?!\\s*的?\\s*(?:功能|實作|实作|實現|实现|速度|效能|性能|API|api|介面|接口|模組|模块|元件|组件|引擎|演算法|算法|程式|程序|代碼|代码|服務|服务|系統|系统|框架|套件|外掛|插件|欄|栏|框|頁面|页面|紀錄|记录|歷史|历史|工具))';

const WEB_SEARCH_PHRASES: readonly RegExp[] = [
  new RegExp(`${PLACE}\\s*(?:上\\s*)?(?:[去來来]\\s*)?(?:(?:搜尋|搜索|查詢|查询)${NOT_A_TOPIC}|(?:搜|查|找)(?![尋索詢询]))${NOT_REPORTED}`, 'g'),
  new RegExp(`(?:搜尋|搜索|搜)(?:一下)?\\s*${PLACE}`, 'g'),
  new RegExp(`(?<![物車车互])(?:聯網|联网)\\s*(?:[去來来]\\s*)?(?:${ACT}|看看|看一下)${NOT_REPORTED}`, 'g'),
  /查證|查证|核實|核实|查核|fact[\s-]?check/gi,
  new RegExp(`(?:搜尋|搜索|查詢|查询)${NOT_REPORTED}[^\\n。？?！!]{0,16}?(?:是否正確|是否正确|是否無誤|是否无误|正確無誤|正确无误|是否屬實|是否属实|是不是真的|對不對|对不对)`, 'g'),
  /(?:google|谷歌|估狗)\s*一下/gi,
  new RegExp(`(?<!(?<![幫帮讓让])我\\s*)(?:查|找|搜)(?:一下|一查|查|找)?\\s*(?:網路|网络|網上|网上)\\s*上?(?<=上)(?![^，,。.!?！？\\n]{0,6}?(?:找到|查到|搜到|看到)(?:的|了))`, 'g'),
  /(?:^|[\s，,。！!？?；;]|幫我|帮我|請|请|你|去|先)(?:上網|上网)\s*(?:去\s*)?(?:看看|看一下|瞧瞧)/g,
  /(?:幫我|帮我|請|请|你|去|先)\s*(?:google|谷歌|估狗)(?![a-z])(?!\s*(?:docs?|drive|sheets?|slides?|maps?|play|meet|chrome|帳號|账号|帳戶|账户|翻譯|翻译|地圖|地图|雲端|云端|日曆|日历|文件|試算表|简报|簡報|的|上班|工作|面試|面试|實習|实习|應徵|应征|任職|任职|總部|总部|公司|員工|员工|股))/gi,
  /(?<!(?<![a-z])(?:i|we|they|he|she)\s+)(?<![a-z])search(?:es|ing)?\s+for\s+[^.?!\n]{1,40}?\s+online(?![a-z])/gi,
  /(?<![a-z])(?:do|run|perform|try|make|start)\s+(?:a\s+|an\s+|some\s+)?(?:quick\s+)?(?:web|internet|online)\s+search(?:es)?(?![a-z])/gi,
  /(?<![a-z])search(?:es|ing)?\s+(?:the\s+)?(?:web|internet|online)(?![a-z])/gi,
  /(?<![a-z])(?:google|googling)\s+(?:it|this|that)(?![a-z])/gi,
  /(?<![a-z])look\s+(?:it|this|that)\s+up\s+online(?![a-z])/gi,
  /(?<![a-z])browse\s+the\s+web(?![a-z])/gi,
];

export function looksLikeWebSearchRequest(text: string): boolean {
  const haystack = maskQuoted(instructionLines(intentView(text).stripped));
  if (!haystack) return false;
  return WEB_SEARCH_PHRASES.some((pattern) =>
    [...haystack.matchAll(pattern)].some((match) => !negatedBefore(haystack, match.index ?? 0)));
}

export function autoEnablesWeb(text: string, state: { web: boolean; webOff: boolean }): boolean {
  if (state.web || state.webOff) return false;
  return looksLikeWebSearchRequest(text);
}
