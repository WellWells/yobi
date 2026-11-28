import { instructionLines, intentView, negatedRightBefore, splitInstructionHead } from './intentText';

/**
 * Whether a plain-chat message asks for something only a lookup can answer: weather, air quality,
 * a stock price, an exchange rate or how either moved, the lunar date or the almanac, the receipt lottery, an App Store or Google Play price or in-app purchases, what a product costs in the shops, or what is new right now. Such a message runs as an agent turn
 * (that message only; the composer mode is left as the user set it). Each topic must come with a
 * question about it, so mentioning the weather in passing does not count. Code and quoted lines
 * never count, nor the middle of a long paste. A miss answers a live figure from memory and a
 * false positive costs one agent turn, so recall comes first; only a sentence plainly about how
 * a thing works, or about a story the user already has, is left to plain chat.
 */

/** A question or a request for the figure, close after the topic word. */
const ASKING = '[^。\\n]{0,10}?(?:如何|怎麼樣|怎么样|怎樣|怎样|好嗎|好吗|嗎|吗|呢|多少|幾度|几度|幾點|几点|預報|预报|會不會|会不会|\\?|？)';

/** Asking for the list or the item, close after a "what is new" word. */
const LISTING = '[^。\\n]{0,12}?(?:有哪些|有什麼|有什么|是哪|哪些|哪款|哪個|哪个|是什麼|是什么|推薦|推荐|嗎|吗|呢|\\?|？)';

/** Asking which day, or what the almanac says about one, close after an almanac word. */
// The almanac's "avoid" but not the word for "taboo": taboos of the lunar new year are customs, not a day.
const ALMANAC_ASKING = '[^。\\n]{0,10}?(?:幾號|几号|幾月|几月|初幾|初几|哪天|哪一天|哪幾天|哪几天|是什麼|是什么|多少|宜|(?<!禁)忌|沖|冲|嗎|吗|呢|\\?|？)';

/** Doing something on a day the almanac rates. */
const ALMANAC_ACT = '(?:搬家|入宅|入厝|結婚|结婚|嫁娶|訂婚|订婚|開市|开市|開業|开业|開工|开工|動土|动土|出行|安葬|安床)';
/** A day or a period: without one, "are we right to get married?" asks for an opinion, not for the almanac. */
const ALMANAC_DAY = '(?:今天|今日|明天|明日|後天|后天|這週|这周|這周|本週|本周|下週|下周|週末|周末|這個月|这个月|本月|下個月|下个月|今年|明年|\\d+\\s*[月號号日]|[一二三四五六七八九十]+月|星期|禮拜|礼拜|週[一二三四五六日]|周[一二三四五六日]|哪天|哪一天|哪幾天|哪几天)';
const WHICH_DAY = '(?:哪天|哪一天|哪幾天|哪几天|什麼時候|什么时候|何時|何时)';

/** A coin, a currency or a quoted asset, before "how much now" or "exchanges for how much". */
const ASSET = '(?:台積電|台积电|大盤|大盘|加權指數|加权指数|指數|指数|台幣|台币|新台幣|新台币|美元|美金|日圓|日圆|日幣|日币|日元|歐元|欧元|英鎊|英镑|人民幣|人民币|港幣|港币|韓元|韩元|比特幣|比特币|以太幣|以太币|狗狗幣|狗狗币|加密貨幣|加密货币|黃金|黄金|金價|金价|油價|油价|BTC|ETH|ETF|\\.TW)';

/** Asking for the list or the news itself: no bare question particle or mark, which ends any question about a story. */
const NEWS_LISTING = '[^。\\n]{0,12}?(?:有哪些|有什麼|有什么|是哪|哪些|是什麼|是什么|推薦|推荐)';

/** A stock, an index or a currency, named before a word about its move. */
const MARKET_WORD = '(?:股|台積電|台积电|大盤|大盘|指數|指数|台幣|台币|新台幣|美元|美金|日圓|日圆|日幣|日币|歐元|欧元|人民幣|人民币|匯|汇|幣|币|ETF|\\.TW)';

/** A temperature as a part's spec or a gauge, not today's reading: "what is the DHT11's temperature range?" */
const NOT_A_READING = '(?![^。\\n]{0,2}?(?:範圍|范围|上限|下限|規格|规格|單位|单位|感測|感测|計|计|轉換|转换))';

/** Asked for as an order rather than a question: "check the weather in Taipei", "tell me tomorrow's weather". */
const LOOKUP_ORDER = '(?:查|告訴我|告诉我|跟我說|跟我说|報一下|报一下)';
const LIVE_TOPIC = '(?:天氣|天气|氣溫|气温|天氣預報|天气预报|空氣品質|空气质量|AQI|股價|股价|匯率|汇率)';

/** A product being built, not a price asked for: "write me a price-comparison scraper". */
const NOT_A_PRICE_ASK = '(?!爬蟲|爬虫|程式|程序|網站|网站|系統|系统|工具|功能|插件|外掛|外挂|腳本|脚本|app|App|APP)';
/** The same after a lookup topic: "write me a weather-lookup program", "make an exchange-rate LINE bot". */
const NOT_A_PRODUCT = '(?!的?\\s*(?:[A-Za-z]+\\s*)?(?:爬蟲|爬虫|程式|程序|網站|网站|系統|系统|工具|功能|插件|外掛|外挂|腳本|脚本|機器人|机器人|流程|排程|自動化|自动化|app|App|APP|bot|Bot|BOT|API|api)(?![a-z]))';
/** A count, not a price: "how many people mine bitcoin now", "how many employees TSMC has". */
const NOT_A_COUNT = '(?!\\s*(?:人|個|个|位|名|家|間|间|座|廠|厂|台(?![幣币灣湾])|部|次|年|天|歲|岁|種|种|條|条|張|张|國|国|顆|颗))';

const TOOL_PHRASES: readonly RegExp[] = [
  // weather
  new RegExp(`(?:天氣|天气|氣溫|气温|溫度|温度|降雨機率|降雨机率|體感溫度|体感温度|紫外線|紫外线)${NOT_A_READING}${ASKING}`),
  new RegExp(`${LOOKUP_ORDER}[^。\\n]{0,8}?${LIVE_TOPIC}${NOT_A_READING}${NOT_A_PRODUCT}`, 'i'),
  /(?<![a-z])(?:is|will)\s+it\s+(?:be\s+|going\s+to\s+be\s+)?(?:colder|warmer|hotter|cooler)(?![a-z])/i,
  /(?:會不會|会不会|要不要帶傘|要不要带伞)[^。\n]{0,6}(?:下雨|下雪)/,
  /(?:會|会)下(?:雨|雪)(?:嗎|吗|\?|？)/,
  // "Will it rain tomorrow?": no weather word, still a forecast.
  // Not a taste ("do you like rain?") — a story is left out by KNOWLEDGE ("did it rain that day in the novel?").
  /(?<!喜歡|喜欢|愛|爱|討厭|讨厌|怕)(?:下|有)(?:雨|雪)了?(?:嗎|吗|呢|\?|？)/,
  /(?<![a-z])(?:will|is)\s+it\s+(?:going\s+to\s+)?(?:rain|snow)(?:ing)?(?![a-z])/i,
  /(?<![a-z])(?:weather|forecast)(?![a-z])[^.\n]{0,30}(?:\?|today|tomorrow|tonight|this week)/i,
  /(?<![a-z])(?:what'?s|how'?s|what is|how is)\s+the\s+(?:weather|temperature)(?![a-z])/i,
  // air quality
  new RegExp(`(?:空氣品質|空气质量|空品|AQI|PM2\\.?5)${ASKING}`, 'i'),
  // "in Taipei", not "the AQI chart in my React app".
  /(?<![a-z])(?:air\s+quality|aqi|pm\s?2\.?5)(?![a-z0-9])(?!\s+(?:charts?|graphs?|components?|widgets?|cards?|data|api|fields?|values?|columns?|icons?|badges?|sensors?|module)(?![a-z]))[^.\n]{0,30}?(?<![a-z])(?:today|tomorrow|tonight|now|this\s+week|(?:in|at|near)(?!\s+(?:my|the|your|our|this|a|an)(?![a-z]))|like)(?![a-z])/i,
  // stock price
  new RegExp(`(?:股價|股价|收盤價|收盘价|現在多少錢一股)${ASKING}`),
  /(?<![a-z])stock\s+price(?![a-z])/i,
  // exchange rate
  new RegExp(`(?:匯率|汇率)${ASKING}`),
  /(?<![a-z])exchange\s+rate(?![a-z])/i,
  // "How many NT dollars for one US dollar", "what's the yen at now": the figure asked for by its
  // asset alone. "How much was this meal" and "how much did the rent go up" name no asset, so they stay.
  new RegExp(`${ASSET}[^。\\n]{0,6}?(?:換|换|兌|兑)[^。\\n]{0,4}?(?:多少|幾|几)${NOT_A_COUNT}`, 'i'),
  new RegExp(`${ASSET}[^。\\n]{0,4}?(?:現在|现在|目前|今天|今日|最新)[^。\\n]{0,3}?(?:(?:多少|幾|几)${NOT_A_COUNT}|價格|价格|報價|报价|股價|股价|匯率|汇率)`, 'i'),
  /(?<![a-z])(?:bitcoin|btc|ethereum|eth|gold|oil)\s+price(?![a-z])/i,
  /(?<![a-z])how\s+much\s+is\s+(?:a\s+|one\s+)?(?:bitcoin|btc|ethereum|eth|(?:us\s+)?dollars?|usd|euros?|eur|yen|jpy)(?![a-z])/i,
  // A move over time: 「最近三個月台幣升值多少？」「台積電近半年漲了多少」. 漲了／跌了／走勢 alone
  // also describe a fall or a weight, so they count only after a market word.
  new RegExp(`(?:升值|貶值|贬值|漲幅|涨幅|跌幅)${ASKING}`),
  new RegExp(`${MARKET_WORD}[^。\\n]{0,8}?(?:漲了|涨了|跌了|走勢|走势)${ASKING}`, 'i'),
  // The lunar date and the almanac: 「今天是農曆？」 must not be answered from memory.
  new RegExp(`(?:農曆|农历|陰曆|阴历|農民曆|农民历|黃曆|黄历|通勝|通胜|宜忌|黃道吉日|黄道吉日|好日子|吉日)${ALMANAC_ASKING}`),
  new RegExp(`${ALMANAC_DAY}[^。\\n]{0,10}?(?:適合|适合|宜不宜|可以)[^。\\n]{0,4}?${ALMANAC_ACT}[^。\\n]{0,6}?(?:嗎|吗|\\?|？|${WHICH_DAY})`),
  new RegExp(`(?:適合|适合|宜不宜|可以)[^。\\n]{0,4}?${ALMANAC_ACT}[^。\\n]{0,6}?(?:${WHICH_DAY}|的日子)`),
  new RegExp(`${WHICH_DAY}[^。\\n]{0,4}?(?:適合|适合|宜)[^。\\n]{0,4}?${ALMANAC_ACT}`),
  new RegExp(`(?:春節|春节|元宵|端午|七夕|中元|中秋|重陽|重阳|除夕|冬至|清明)(?:節|节)?[^。\\n]{0,4}?(?:是|在)?(?:幾號|几号|幾月|几月|哪天|哪一天|什麼時候|什么时候|星期幾|星期几)`),
  /(?<![a-z])(?:lunar\s+(?:date|calendar)|chinese\s+almanac)(?![a-z])[^.\n]{0,30}\?/i,
  // The receipt lottery: new numbers every two months, so a model's memory is always a period behind.
  // 對發票 only as its own verb: 核對發票金額 and 針對發票 are bookkeeping, not the lottery.
  /(?<![核比校針针])(?:對|对)(?:一下)?(?:統一|统一)?(?:發票|发票)/,
  new RegExp('(?:發票|发票)[^。\\n]{0,6}?(?:中獎|中奖|開獎|开奖|對獎|对奖)'),
  new RegExp('(?:這期|这期|本期|上期|上一期|最新一期)(?:的)?(?:統一|统一)?(?:發票|发票)'),
  new RegExp('(?<![\\dA-Za-z])(?:[A-Za-z]{2}[-\\s]?)?\\d{8}(?!\\d)[^。\\n]{0,6}?(?:(?:有沒有中|有没有中)(?![文間间國国心午])|中了嗎|中了吗|有中嗎|有中吗|中獎|中奖)'),
  /(?<![a-z])(?:receipt|uniform[-\s]+invoice|invoice)\s+(?:lottery|winning\s+numbers?)(?![a-z])/i,
  // App Store / Google Play prices: in-app purchases change and differ per store; a model's memory is a guess.
  new RegExp(`(?:內購|内购|App內購買|App 內購買|應用程式內購買|应用内购买|訂閱方案|订阅方案)${ASKING}`, 'i'),
  new RegExp(`(?:App\\s?Store|iOS|iPhone|iPad|Google\\s?Play|Play\\s?Store|Android|安卓)[^。\\n]{0,16}?(?:價格|价格|售價|售价|要錢|要钱|免費|免费)${ASKING}`, 'i'),
  /(?<![a-z])in[-\s]app\s+purchases?(?![a-z])[^.\n]{0,40}(?:\?|cost|price|how much)/i,
  /(?<![a-z])how\s+much\s+(?:is|does)[^.\n]{0,40}(?:on\s+(?:the\s+app\s+store|google\s+play|the\s+play\s+store)|in[-\s]app)(?![a-z])/i,
  // Shop prices: they change by the hour and differ per shop, so a remembered one is a guess.
  // 多少錢 alone is not here: it also asks about a share, a fare or a bill.
  new RegExp(`(?:最便宜|最低價|最低价|均價|均价|平均價格|平均价格|價位|价位|(?:比價|比价)${NOT_A_PRICE_ASK}|哪家便宜|哪裡便宜|哪里便宜|哪裡買|哪里买)${ASKING}`),
  new RegExp(`(?:幫我|帮我|幫忙|帮忙|請|请)[^。\\n]{0,12}?(?:比價|比价)${NOT_A_PRICE_ASK}`),
  // The asking word first, and often no question mark: 「哪裡最便宜」「去哪買最划算」.
  /(?:哪裡|哪里|哪家|哪間|哪间|哪邊|哪边|哪個通路|哪个渠道|去哪)[^。\n]{0,3}?(?:最便宜|比較便宜|比较便宜|最划算|比較划算|比较划算|最低價|最低价)/,
  // What is new right now (releases, launches, the news): only when asked about, not merely named.
  new RegExp(`(?:新上映|上映中|即將上映|近期上映|院線|新上市|新推出|剛發表|新發表|最新款|最新版|最新型號)${LISTING}`),
  // The news, but not a story the user points at or pasted ("what's the point of this news story?"),
  // nor a journalism department or a press release.
  new RegExp(`(?<!(?:這|这|那|此|該|该|本|以下|上面|下面|上述)[篇則则個个份段條条]?[^，,。.!?！？\\n]{0,4})(?:最新消息|新聞|新闻|頭條|头条|快訊|快讯)(?![系稿])${NEWS_LISTING}`),
  // The asking word first, or a question particle or mark right on the noun ("any news?", "tech
  // news?"). A story the user points at stays out by the same lookbehind.
  new RegExp(`(?<!(?:這|这|那|此|該|该|本|以下|上面|下面|上述)[篇則则個个份段條条]?[^，,。.!?！？\\n]{0,4})(?:有什麼|有什么|有沒有|有没有|有哪些)[^，,。.!?！？\\n]{0,6}?(?:最新消息|新聞|新闻|頭條|头条|快訊|快讯)(?![系稿])`),
  new RegExp(`(?<!(?:這|这|那|此|該|该|本|以下|上面|下面|上述)[篇則则個个份段條条]?[^，,。.!?！？\\n]{0,4})(?:最新消息|新聞|新闻|頭條|头条|快訊|快讯)(?![系稿])了?(?:嗎|吗|呢|\\?|？)`),
  // Not a news feature being built: "a top news section", "a breaking news ticker".
  /(?<![a-z])(?:(?:latest|today'?s|breaking|top)\s+(?:news|headlines)|(?:news|headlines)\s+today)(?![a-z])(?!\s+(?:sections?|tickers?|widgets?|components?|pages?|bars?|banners?|modules?|layouts?|cards?|feeds?|apps?|api|sites?|websites?|templates?|ui|carousels?)(?![a-z]))/i,
  new RegExp(`最新(?:的)?[^。\\n]{0,12}?(?:有哪些|是哪|哪款|哪個|哪个|是什麼|是什么)`),
  new RegExp(`(?:今天|今日|最近|這週|这周|本週|本周)[^。\\n]{0,8}?(?:新聞|新闻|頭條|头条|大事)`),
];

/**
 * A question about how a figure works rather than what it is now: how is an exchange rate decided,
 * what does PM2.5 mean, what is an exchange rate? Its clause is answered from knowledge whatever it
 * ends with.
 */
const KNOWLEDGE: readonly RegExp[] = [
  // A story's weather and a taste are not today's figure: "did it rain in the novel?", "do you like snow?".
  /(?:小說|小说|故事|劇情|剧情|劇|剧|書|书|夢|梦|電影|电影|遊戲|游戏|漫畫|漫画|動畫|动画)(?:裡|里|中)[^。，,\n]{0,10}?(?:下雨|下雪|有雨|有雪|天氣|天气)|你(?:喜歡|喜欢|愛|爱|討厭|讨厌)/,
  /原理|為什麼|为什么|為何|为何|什麼意思|什么意思|是怎麼(?!樣)|是怎么(?!样)|的影響|的影响|定義|定义|由來|由来|怎麼(?:計算|算|決定|換算|形成|運作|產生|來的)|怎么(?:计算|算|决定|换算|形成|运作|产生|来的)/,
  /(?<![a-z])(?:why|what\s+(?:is|are)\s+an?|what\s+does\s+[^.?!\n]{0,30}?\s+mean|how\s+(?:is|are|does|do)\s+[^.?!\n]{0,30}?\s+(?:determined|calculated|measured|formed|work)|how\s+[^.?!\n]{1,30}?\s+(?:is|are)\s+(?:determined|calculated|measured|formed))(?![a-z])/i,
];

/** A head asking to transform the text after it: what follows is material ("translate to English: how's the weather today?"). */
const TRANSFORM_HEAD = /翻譯|翻译|翻成|譯成|译成|改寫|改写|潤飾|润饰|潤稿|润稿|校對|校对|摘要|總結|总结|(?<![a-z])(?:translate|rewrite|proofread|paraphrase|summari[sz]e)(?![a-z])/i;

/** The words the request is read from: a long paste only at its ends, a translate head alone. */
function readableScope(text: string): string {
  const lines = instructionLines(intentView(text).stripped);
  const split = splitInstructionHead(lines);
  return split && TRANSFORM_HEAD.test(split.head) ? split.head : lines;
}

export function looksLikeToolRequest(text: string): boolean {
  const scope = readableScope(text);
  if (!scope) return false;
  // Each sentence on its own: "will it rain today? why has it rained so much lately" still asks for the forecast.
  return scope
    .split(/(?<=[。！!？?\n])/)
    .some((clause) => !KNOWLEDGE.some((pattern) => pattern.test(clause)) && TOOL_PHRASES_ALL.some((pattern) => asksLive(pattern, clause)));
}

/** Every phrase, global, so each hit in a clause is checked for a negator. */
const TOOL_PHRASES_ALL: readonly RegExp[] = TOOL_PHRASES.map((pattern) => new RegExp(pattern.source, `${pattern.flags.replace('g', '')}g`));

/**
 * A hit that is not refused right before it: "no need to check the weather for me" asks for no
 * lookup. A negator further back refuses something else — "I don't want to check the weather by
 * hand every day" still wants the weather — so a miss here stays the cheap side.
 */
function asksLive(pattern: RegExp, clause: string): boolean {
  return [...clause.matchAll(pattern)].some((match) => !negatedRightBefore(clause, match.index ?? 0));
}
