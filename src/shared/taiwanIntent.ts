import { negatedRightBefore } from './intentText';
import { TAIWAN_COMPANY_NAMES, TAIWAN_LISTED_CODES } from './taiwanCompanies';

const NOT_A_LOOKUP = /翻譯|翻译|翻成|譯成|译成|英文|日文|怎麼說|怎么说|怎講|怎讲|寫|写|笑話|笑话|故事|小說|小说|公告稿|文案|範本|范本|模板|公式|欄位|栏位|變數|变量|程式|程序|python|excel|函數|函数|折線圖|折线图|我們公司|我们公司|我們店|我们店|本公司|我司|為什麼|为什么|為何|为何|為啥|为啥|原理|什麼意思|什么意思|是啥|白話|白话|什麼是|什么是|何謂|何谓|解釋|解释|差在哪|差別|差别|關係|关系|(?:怎麼|怎么|如何)(?:看懂|看|算|計算|计算|來的|来的)|是從哪|是从哪|(?<![a-z])(?:translate|write|explain|what\s+(?:is|are)\s+an?|how\s+(?:is|are)\s+[^.?!]*calculated)(?![a-z])/i;
const ABOUT_THE_TERM = /^\s*[\p{Script=Han}A-Za-z/]{2,6}(?:是什麼|是什么)/u;

const ASK = '(?:如何|怎麼樣|怎么样|怎樣|怎样|好嗎|好吗|好不好|嗎|吗|ㄇ|嘛|呢|沒|没|多少|幾|几|哪|誰|谁|何時|何时|啥|什麼|什么|查|看一下|列|抓重點|抓重点|\\?)';

const FIGURE = '(?:本益比|市盈率|殖利率|股息率|淨值比|净值比|市淨率|市净率|每股盈餘|每股盈余|(?<![a-z])EPS(?![a-z])|財報|财报|季報|季报|營收|营收|毛利率|營益率|营益率|淨利|净利|股利|股息|配息|配股|領息|领息|除息|除權|除权|法說|法说|三大法人|外資|外资|投信|自營商|自营商|融資|融资|融券|券資比|券资比|[大散]戶持股|[大散]户持股|千張大戶|千张大户|成交量|處置|处置|重大訊息|重大讯息|重訊|重讯|填息|自結|自结|獲利|获利|[漲涨跌]幅|市值|目標價|目标价|股價|股价|收盤|收盘|漲停|涨停|跌停|報酬率|报酬率)';
const CHART = '(?:(?<!談判|谈判)(?:籌碼|筹码)|(?<![個个])(?:月線|月线)(?!上(?!彎|弯|方|揚|扬))|季線|季线|均線|均线|(?<![a-z])(?:KD|MACD)(?![a-z]))';
const JARGON = /[漲涨跌]了?(?:幾|几|多少)(?:趴|%|點|点)|[漲涨跌]停|爆量|亮燈|亮灯|攤平|摊平|套在|套牢|收紅|收红|收黑|收綠|收绿|成交值|成交量|買超|买超|賣超|卖超|注意股|處置股|处置股|零股|當沖|当冲|[折溢][價价](?:還是?|还是?|多少|幾|几).{0,4}|現股|现股|K線|K线|[漲涨]比較多|[漲涨]比较多|加碼|加码|減碼|减码|每股/i;

const SHARE = '(?:股票|個股|个股|這檔|这档|這支股|这支股|存股|概念股|ETF|上市公司|上櫃公司|上柜公司|上市櫃|上市柜)';
const RANK = '(?:最高|最低|最多|最少|最慘|最惨|排行|排名|第一|前\\s*[\\d一二三四五六七八九十]+|哪些|哪幾|哪几|推薦|推荐)';

const VERDICT = '(?:如何|怎麼樣|怎么样|怎樣|怎样|好嗎|好吗|好不好|值得|表現|表现|走勢|走势|走得|展望|前景|現況|现况|還有肉|还有肉)';
const TRADE = '(?:買|买|賣|卖|追|撿|捡|進場|进场|出場|出场|加碼|加码|減碼|减码|套牢|存(?!在)|抱|漲|涨|跌|收多少|收在|紅|红|綠|绿|貴|贵|便宜|賺|赚|虧|亏|一張|一张|一股|配多少|配幾|配几|每股|現價|现价|幾塊|几块|開盤|开盘|爆量|成交|亮燈|亮灯|多少錢|多少钱|多少|公告|消息|新聞|新闻|量)';
const FILLER = '(?:的|上季|上一季|這季|这季|本季|最新一季|現在|现在|目前|今天|今日|今年|昨天|明天|最近|最新|這波|这波|這次|这次|這價位|这价位|這禮拜|这礼拜|這週|这周|上週|上周|上個月|上个月|到第[一二三四]季|總共|总共|這樣|这样|到底|股票|這檔|这档|還|还|能不能|能|可以|可不可以|該不該|该不该|要不要|要|會不會|会不会|會|会|又|在|再|算|適合|适合|值得|有發啥|有|太|[\\s,，])';
const AFTER_NAME = new RegExp(`^(?:\\.TWO?)?${FILLER}*(?:${VERDICT}|${TRADE}|呢)`, 'i');
const BEFORE_NAME = /(?:一張|一张|買|买|賣|卖|進場|进场|加碼|加码|持有|存|分析|股票|個股|个股|代號|代号|股號|股号|看看|看一下|查一下|查)\s*$/;
const AFTER_BOUGHT = /^\s*(?:$|[?!,。]|嗎|吗|ㄇ|好|會|会|還是|还是|太|可以|怎|如何|這|这|的?(?:股票|風險|风险))/;
const BARE = /^\s*(?:股票|股價|股价)?\s*[?!]?\s*$/;

const COMPANY_ASK = new RegExp(`${FIGURE}|${CHART}|股票|個股|个股|這檔|这档|(?<![a-z])(?:stocks?|shares?|dividend|earnings|p/?e)(?![a-z])`, 'i');
const ENGLISH_ASK = /(?<![a-z])(?:how(?:'s|\s+is|\s+are)|ex-?dividend|price|buy|sell|doing)(?![a-z])/i;

const CODES = /(?<![\d.:/\-#$A-Za-z])(?:00\d{2,4}[A-Za-z]?|\d{4})(?![\d:/\-%]|\.\d|[A-Za-z]|\s*(?:年|元|塊|块|萬|万|人|個|个|次|公里|公尺|公斤|公克|克|字|ml|g(?![a-z])))/gi;
const NOT_A_CODE_BEFORE = /(?:(?<![a-z])(?:port|to|from)|總共|总共|一共|吃了|花了|付了)\s*$/i;
const YEAR = /^(?:19|20[0-4])\d/;
const SAYS_SHARE = /^(?:\.TWO?(?![A-Za-z])|\s*(?:股票|股價|股价|這檔|这档|這支|这支))/i;

const NICKNAMES = ['台積', '台积', '台GG', '高股息', '台灣50', '台湾50', '中華車', '中华车'];
const LONGEST_NAME = 8;
let listed: { codes: ReadonlySet<string>; names: ReadonlySet<string> } | null = null;

function lists(): { codes: ReadonlySet<string>; names: ReadonlySet<string> } {
  listed ??= { codes: new Set(TAIWAN_LISTED_CODES), names: new Set([...TAIWAN_COMPANY_NAMES, ...NICKNAMES]) };
  return listed;
}

interface Span { start: number; end: number; code: boolean }

function sharesIn(clause: string): Span[] {
  const { codes, names } = lists();
  const spans: Span[] = [];
  for (const match of clause.matchAll(CODES)) {
    const [code] = match;
    const end = match.index + code.length;
    if (NOT_A_CODE_BEFORE.test(clause.slice(0, match.index))) continue;
    const said = SAYS_SHARE.test(clause.slice(end)) || /(?:股票|個股|个股|代號|代号|股號|股号)\s*$/.test(clause.slice(0, match.index));
    if (said || code.startsWith('00') || (codes.has(code) && !YEAR.test(code))) spans.push({ start: match.index, end, code: true });
  }
  for (let start = 0; start < clause.length; start++) {
    for (let length = Math.min(LONGEST_NAME, clause.length - start); length >= 2; length--) {
      if (!names.has(clause.slice(start, start + length))) continue;
      spans.push({ start, end: start + length, code: false });
      start += length - 1;
      break;
    }
  }
  return spans;
}

function refused(clause: string, start: number): boolean {
  const verb = /(?:查詢|查询|查|看|找)\s*$/.exec(clause.slice(0, start));
  return negatedRightBefore(clause, start) || (verb !== null && negatedRightBefore(clause, verb.index));
}

function isMaterial(clause: string): boolean {
  return NOT_A_LOOKUP.test(clause) || ABOUT_THE_TERM.test(clause);
}

const TAIWAN_MARKET = /台股|加權指數|加权指数|櫃買|柜买|上市櫃|上市柜/;
const MARKET_ASK = new RegExp(`${ASK}|${RANK}|${FIGURE}`, 'i');

export function asksAboutTaiwanShare(text: string): boolean {
  const clause = text.replace(/臺/g, '台');
  if (isMaterial(clause)) return false;
  if (TAIWAN_MARKET.test(clause) && MARKET_ASK.test(clause)) return true;
  return sharesIn(clause).some(({ start, end, code }) => {
    const [before, after] = [clause.slice(0, start), clause.slice(end)];
    if (refused(clause, start)) return false;
    if (COMPANY_ASK.test(clause) || JARGON.test(clause) || AFTER_NAME.test(after)) return true;
    if (BEFORE_NAME.test(before) && AFTER_BOUGHT.test(after)) return true;
    return code && (ENGLISH_ASK.test(clause) || ASKS.test(after) || (before.trim() === '' && BARE.test(after)));
  });
}

const MOVING_TIME = /今天|今日|昨天|現在|现在|現再|目前|最近|最新|這波|这波|這次|这次|下次|上次|這季|这季|上季|上一季|這個月|这个月|上個月|上个月|這週|这周|這禮拜|这礼拜|今年|剛剛|刚刚|又/;
const HEADCOUNT = /員工|员工|[幾几多]少?(?:個|个|位|名|座|間|间)(?:人|廠|厂|員|员|據點|据点|門市|门市)/;
const ASKS = new RegExp(ASK, 'i');

const ANY_SHARE: readonly RegExp[] = [
  new RegExp(`^\\s*[\\p{Script=Han}A-Za-z0-9-]{2,8}\\s*(?:最新|最近)?的?\\s*${FIGURE}\\s*\\??$`, 'iu'),
  new RegExp(`${FIGURE}.{0,14}?(?:${ASK}|${RANK})|(?:哪天|何時|何时|什麼時候|什么时候|多少|${RANK}).{0,8}?${FIGURE}`, 'i'),
  new RegExp(`${SHARE}.{0,8}?(?:${VERDICT}|${RANK})|${RANK}.{0,14}?${SHARE}|${SHARE}.{0,4}?(?:可以|能|該|该)?(?:買|买|賣|卖)(?:嗎|吗)`, 'i'),
  /(?<![a-z])how(?:'s|\s+is|\s+are)\s+.{1,24}?\s+(?:stock|shares?)(?![a-z])/i,
  /(?<![a-z])(?:p\/?e\s+ratio|dividend(?:\s+yield)?|eps|earnings|market\s+cap)\s+(?:of|for)\s+[a-z0-9]/i,
];

export function asksAboutAnyShare(text: string): boolean {
  if (isMaterial(text)) return false;
  if (JARGON.test(text) && new RegExp(`${ASK}|是怎|[誰谁]|還是|还是`).test(text)) return true;
  if (MOVING_TIME.test(text) && !HEADCOUNT.test(text) && ASKS.test(text) && sharesIn(text).some(({ start }) => !refused(text, start))) return true;
  return asksAboutTaiwanShare(text) || ANY_SHARE.some((pattern) => {
    const match = pattern.exec(text);
    return match !== null && !negatedRightBefore(text, match.index);
  });
}

const DAY = '(?:今天|今日|今晚|明天|明日|後天|后天|下午|晚上|現在|现在|剛|刚|最近|這週|这周|這禮拜|这礼拜|下週|下周|星期|禮拜|礼拜|週[一二三四五六日]|周[一二三四五六日]|颱風|台風|台风)';
const PLACE = '(?:[市縣县區区鄉乡鎮镇里村路街段巷站]|台北|新北|桃園|桃园|台中|台南|高雄|基隆|新竹|苗栗|彰化|南投|雲林|云林|嘉義|嘉义|屏東|屏东|宜蘭|宜兰|花蓮|花莲|台東|台东|澎湖|金門|金门|這邊|这边|這裡|这里|我家|我們這|我们这)';
const LIFE_ASK = '(?:嗎|吗|ㄇ|呢|沒啦|没啦|了沒|了没|幾點|几点|何時|何时|什麼時候|什么时候|啥時|啥时|多久|哪|喔|查|公告|\\?)';

const OUTAGE = /停水|停電|停电|跳電|跳电|斷電|断电|斷水|断水|復水|复水|復電|复电|沒水|没水|(?<!手機|手机|電池|电池|筆電|笔电|快)(?:沒電|没电)|突然全黑|整排都?暗|水.{0,6}?才[會会]?[來来]|[降減减][壓压]供水|水[變变]超?小|水(?:怎麼|怎么)沒|水(?:怎麼|怎么)没/;
const OFF_WORK = /停班|停課|停课|颱風假|台風假|台风假|放假|上班|上課|上课|上學|上学/;
const ASKS_OFF = /(?:要|用|需要|得|會|会|有|放|是否|宣布|公布|公佈|哪些|還|还).{0,6}?(?:上班|上課|上课|上學|上学|放假|颱風假|台風假|台风假|停班|停課|停课)|(?:停班|停課|停课|颱風假|台風假|台风假).{0,8}?(?:嗎|吗|ㄇ|呢|沒|没|\?)|哪.{0,8}?放假/;
const OFF_WORK_SCOPE = /停班|停課|停课|颱風|台風|台风|風超|风超|(?:今天|明天|後天|后天|下午).{0,10}?(?:上班|上課|上课|上學|上学|放假)/;
const BIKE = /(?:you\s?bike|ubike|微笑單車|微笑单车|優拜|u拜|公共自行車|公共自行车|腳踏車|脚踏车|自行車|自行车|單車|单车).*?(?:借|還車|还车|有車|有车|有位|空位|位子|[幾几][台輛辆]|可還|可还|left|available|near)|(?:借|還|还|有|any|find).{0,12}?(?:you\s?bikes?|ubikes?|微笑單車|微笑单车)/i;
const BIKE_ASK = /嗎|吗|ㄇ|呢|哪|幾|几|多少|查|\?/;
const HOME = /房價|房价|房屋|實登|实登|房子|成屋|預售屋|预售屋|公寓|大樓|大楼|套房|透天|[兩两二三四]房|一坪|每坪|實價登錄|实价登录/;
const HOME_ASK = /行情|成交價|成交价|成交[總总][價价]|單價|单价|[兩两二三四]房.{0,10}?成交|(?:一坪|每坪|實價登錄|实价登录).{0,16}?(?:多少|幾|几|嗎|吗|查)|房[價价].{0,8}?(?:多少|如何|怎麼樣|怎么样|掉|漲|涨|跌|高嗎|高吗)|[價价]格?多少|(?:租金|房租).{0,4}?行情/;

const all = (...parts: readonly string[]): RegExp => new RegExp(parts.map((part) => `(?=.*${part})`).join('').replace(/^/, '^'), 'i');
const OUTAGE_ASK = [all(DAY, LIFE_ASK), all(PLACE, LIFE_ASK)];

export function asksAboutTaiwanLife(text: string): boolean {
  if (isMaterial(text)) return false;
  const clause = text.replace(/不停[電电]/g, '   ');
  if (OUTAGE.test(clause)) return OUTAGE_ASK.some((pattern) => pattern.test(clause));
  if (OFF_WORK.test(clause) && !/(?:好想|想要?)放/.test(clause) && OFF_WORK_SCOPE.test(clause) && ASKS_OFF.test(clause) && new RegExp(`${LIFE_ASK}|沒|没`).test(clause)) return true;
  if (BIKE.test(clause) && BIKE_ASK.test(clause)) return true;
  return (HOME.test(clause) && HOME_ASK.test(clause)) || /(?:租金|房租).{0,4}?行情/.test(clause);
}

const SHORT_MESSAGE = 80;

export function inAnySentence(text: string, asks: (clause: string) => boolean): boolean {
  const oneLine = text.replace(/\n/g, ' ');
  return (oneLine.length <= SHORT_MESSAGE && asks(oneLine)) || text.split(/(?<=[。!?\n])/).some((clause) => clause.trim() !== '' && asks(clause.replace(/\n/g, ' ')));
}
