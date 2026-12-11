import { LAW_ALIASES } from '../twLaw/lawText';
import type { LegalJurisdiction } from './officialSources';
import { PUBLIC_COURT_NAMES, TW_DOCKET_PATTERN, parseTaiwanDocket } from './legalDocket';

const CHINESE = [
  '民法|民法總則|土地法|公司法|破產法|保險法|信託法|票據法|銀行法|中央法規標準法|行政執行法',
  '著作權法|專利法|商標法|營業秘密法|勞動事件法|最低工資法|勞資爭議處理法|勞動契約|僱傭契約|勞動條件',
  '民事訴訟|刑事訴訟|行政訴訟|消費爭議|侵權行為|損害賠償|不當得利|債務不履行|契約解除|契約終止|定型化契約|違約金',
  '租賃|租金|租約|押金|押租金|返還押金|房屋租賃|租賃住宅|點交|修繕|提前解約|買賣|所有權|抵押權|地上權|相鄰關係|公寓大廈',
  '繼承|遺產|遺囑|特留分|應繼分|拋棄繼承|限定繼承|夫妻財產|離婚|親權|監護權|扶養|贍養費|剩餘財產分配|家庭暴力',
  '基本工資|最低工資|加班費|延長工時|特別休假|資遣費|預告期間|職業災害|職場性騷擾|工資|休息日|調解|仲裁',
  '鑑賞期|猶豫期間|通訊交易|解除權|退貨|商品瑕疵|企業經營者|消費者|網路購物|網購|消費者保護|消費者保護會',
  '賣方|賣家|出賣人|買方|買家|買受人|販售|貨款|出貨|寄出|寄貨|未出貨|交貨|未交貨|收款|付款|退款|現貨|備貨|貨源|預購|履約|履約能力|履約意願|履約真意|詐欺故意|不法所有意圖|施用詐術|債務不履行|給付遲延|催告',
  '就審期間|責問權|言詞辯論|初次辯論|初次言詞辯論|準備程序|合法送達|合法通知|送達|一造辯論|被上訴人|第一審|第二審|被告|抗告|再審|公示送達',
  '締約|締約時|借貸|借款|借據|無罪|有罪|舉證不能|表見代理|危險負擔|給付不能|抵銷|過失相抵|善意取得|瑕疵擔保|契約成立|終止契約|撤銷|確認僱傭關係',
  '著作權|合理使用|重製權|公開傳輸|改作權|引用|授權|智慧財產權|商標|專利|營業秘密|創作性|原創性',
  '個人資料|個資|刪除權|當事人權利|資料外洩|蒐集|利用|肖像權|隱私權|名譽權|言論自由|誹謗|公然侮辱',
  '告訴乃論|告訴期間|偵查|追訴權|詐欺|強制罪|傷害罪|竊盜|侵占|詐騙|刑事責任|正當防衛|無罪推定|舉證責任',
  '交通事故|車禍|肇事逃逸|過失傷害|酒後駕車|酒駕|交通裁決|行政處分|行政救濟|訴願|行政罰法|罰鍰|國家賠償',
  '所得稅法|稅捐稽徵法|遺產稅|贈與稅|所得稅|營業稅|土地增值稅|房屋稅|移民法|入出國及移民法|居留權|入出境',
  '環境影響評估|環境影響評估法|水污染防治法|醫療法|醫療糾紛|醫療過失|醫師法|病人自主權利法|競業禁止|公平交易',
  '婚姻|收養|性別歧視|精神慰撫金|勞工保險|勞工職業災害保險及保護法|定期契約|不定期契約|平等權|比例原則|信賴保護原則',
  '侵害配偶權|通姦罪|除罪化|租金補貼|網路誹謗|強制汽車責任保險法|車禍賠償|行人路權|失業給付|智慧財產及商業法院',
  '消滅時效|除斥期間|保全程序|假扣押|強制執行|支付命令|小額訴訟|法律扶助|訴訟費用|管轄法院|裁判費|上訴期間',
  '法務部|司法院|勞動部|內政部|財政部|經濟部|衛生福利部|公平交易委員會|智慧財產局|金融監督管理委員會|行政院',
  '最高法院|最高行政法院|憲法法庭|高等法院|地方法院|大法庭|大法官解釋|憲法判決|判例|司法解釋|實務見解',
  '民事判決|刑事判決|行政判決|家事判決|民事裁定|刑事裁定|行政裁定|家事裁定',
].join('|');

const JAPANESE = [
  '労働基準法|労働契約法|最低賃金法|民法|刑法|借地借家法|個人情報保護法|消費者契約法|著作権法|特定商取引法|民事訴訟法',
  '敷金|賃貸借|原状回復|相続|遺言|残業代|割増賃金|時間外労働|有給休暇|解雇|交通事故|損害賠償|不法行為|肖像権|返金',
  '個人情報|開示請求|最高裁判所|裁判所|厚生労働省|法務省|消費者庁|国土交通省|個人情報保護委員会',
].join('|');

const CHINESE_SOURCES = [
  '中华人民共和国民法典|中華人民共和國民法典|民法典|中华人民共和国劳动合同法|中華人民共和國勞動合同法|劳动合同法|勞動合同法|劳动法',
  '中华人民共和国个人信息保护法|個人信息保護法|个人信息保护法|网络安全法|数据安全法|消费者权益保护法|未成年人保护法|反不正当竞争法',
  '著作权法|商标法|专利法|公司法|行政处罚法|行政复议法|行政诉讼法|刑事诉讼法|民事诉讼法|刑法|国家赔偿法|社会保险法',
  '劳动争议|劳动仲裁|劳动关系|工资|经济补偿金|竞业限制|加班费|解除劳动合同|夫妻共同债务|继承|侵权责任|诉讼时效|违约责任',
  '全国人民代表大会|最高人民法院|最高人民检察院|人民法院|国务院|司法解释|指导性案例|最高人民法院公报',
  '基本法|勞動關係法|勞動訴訟法典|行政程序法典|刑事訴訟法典|民事訴訟法典|刑法典|商法典|個人資料保護法|消費者權益保護法|終審法院|中級法院|初級法院',
  '僱傭條例|業主與租客綜合條例|個人資料私隱條例|版權條例|差餉物業估價署|勞工處|法律援助署|土地審裁處',
].join('|');

const ENGLISH = [
  'employment contract|employment|employee|worker|independent contractor|dismissal|termination|severance|redundancy|minimum wage|overtime|holiday pay|discrimination',
  'contract|damages|breach of contract|liability|negligence|tort|defamation|injunction|statute of limitations|limitation period|burden of proof',
  'rental agreement|rental deposit|rent|lease|landlord|tenant|tenancy|security deposit|deposit protection|eviction|repairs|notice period|housing',
  'succession|inheritance|intestacy|probate|will|divorce|maintenance|custody|family law|domestic violence|property|land registration',
  'copyright|fair use|fair dealing|public domain|trademark|patent|trade secret|licensing|quotation|parody|exception|educational use',
  'consumer rights|consumer protection|refund|returns|warranty|distance selling|cooling-off period|right of withdrawal|unfair terms|online purchase',
  'GDPR|UK GDPR|data protection|personal data|controller|processor|data subject|right to erasure|right of access|consent|territorial scope|personal information',
  'right to be forgotten|data portability|data breach|HIPAA|CCPA|CPRA|PDPA|PIPEDA|APPI|FLSA|FMLA|ECHR|freedom of information act',
  'tax|income tax|capital gains tax|immigration|visa|asylum|criminal law|self-defense|fraud|theft|appeal|administrative review|mediation|legal aid',
  'environmental law|environmental impact assessment|medical negligence|product liability|antitrust|competition law|public procurement|corporate law',
  'constitution|charter of fundamental rights|general data protection regulation|consumer rights directive|digital services act|digital markets act',
  'consumer rights act|consumer contracts regulations|data protection act|housing act|tenant fees act|employment rights act|equality act|copyright act',
  'fair labor standards act|fair housing act|fair credit reporting act|civil rights act|first amendment|fourth amendment|civil code|penal code',
  'copyright designs and patents act|personal information protection and electronic documents act|personal data protection act|residential tenancies act',
  'supreme court|court of appeal|court of justice|european commission|european parliament|information commissioner|federal trade commission|department of labor',
].join('|');

const PLACES: Record<LegalJurisdiction, string> = {
  TW: '台灣|臺灣|Taiwan',
  JP: '日本|Japan',
  UK: 'England|Wales|Scotland|Northern Ireland|United Kingdom|英國',
  EU: 'European Union|France|Germany|Ireland|Netherlands|Spain|Italy|Belgium|Austria|Poland|Portugal|Sweden|Finland|Denmark|歐盟',
  US: 'United States|District of Columbia|Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming|美國',
  OTHER: '香港|Hong Kong|澳門|澳门|Macau|Macao|中國大陸|中国大陆|中華人民共和國|中华人民共和国|中國|中国|大陸|大陆|Mainland China|China|PRC|新加坡|星加坡|Singapore|加拿大|Canada|Canadian|Ontario|Quebec|British Columbia|澳洲|澳大利亞|Australia|Australian|New South Wales|Victoria|Queensland|Western Australia|紐西蘭|New Zealand',
};

const AGENCY_REFERENCE = /(?:法律|法檢|法制|法規|法人|法授廉|勞職授|(?:勞動條|勞動關|勞保|勞福)(?:\s*[一二三四1-4])?)\s*字\s*第\s*\d{8,12}\s*號/g;
interface Term { at: number; end: number; text: string; place?: boolean }

function dictionary(words: string[], place = false): { match: RegExp; canonical: Map<string, string>; place: boolean } {
  const unique = [...new Set(words)].sort((a, b) => b.length - a.length);
  const escape = (word: string): string => word.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
  const patterns = unique.map(word => /^[a-z]/i.test(word)
    ? '(?<![a-z0-9])' + escape(word) + '(?![a-z0-9])'
    : escape(word));
  return { match: new RegExp(patterns.join('|'), 'gi'), canonical: new Map(unique.map(word => [word.toLowerCase(), word])), place };
}

const topics = dictionary([...Object.keys(LAW_ALIASES), ...Object.values(LAW_ALIASES), ...PUBLIC_COURT_NAMES, ...CHINESE.split('|'), ...CHINESE_SOURCES.split('|'), ...JAPANESE.split('|'), ...ENGLISH.split('|')]);
const places = new Map(Object.entries(PLACES).map(([key, value]) => [key, dictionary(value.split('|'), true)]));

const PUBLIC_CITATIONS: Partial<Record<LegalJurisdiction, RegExp[]>> = {
  TW: [
    AGENCY_REFERENCE,
    TW_DOCKET_PATTERN,
    /釋字\s*第\s*\d{1,3}\s*號/g,
  ],
  US: [/(?<![a-z\d])\d{1,2}\s+U\.?S\.?C\.?\s*§{0,2}\s*\d{1,5}[a-z]?(?:\([a-z0-9]{1,2}\)){0,3}(?![a-z\d])/gi, /(?<!\d)\d{1,3}\s+U\.S\.\s+\d{1,4}(?!\d)/g],
  UK: [/\[(?:19|20)\d{2}\]\s+(?:UKSC|UKHL|EWCA (?:Civ|Crim)|EWHC|UKUT|UKPC)\s+\d{1,4}(?!\d)/gi],
  EU: [/\b(?:C|T)-\d{1,4}\/\d{2}\b/g, /\b(?:regulation|directive)\s+\(EU\)\s+(?:19|20)\d{2}\/\d{1,4}\b/gi],
  JP: [/(?:令和|平成|昭和)\d{1,2}年\s*\((?:受|行ヒ|行ツ|あ|オ|許|し|ク)\)\s*第\d{1,5}号/g],
  OTHER: [
    /第\s*\d{1,3}\/(?:19|20)\d{2}\s*[號号](?:法律|行政法規|行政法规)/g,
    /\((?:19|20)\d{2}\)[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼]\d{0,4}(?:民初|民终|民申|刑初|刑终|行初|行终|执复)\d{1,6}号/g,
    /\[(?:19|20)\d{2}\]\s+(?:HKCFA|HKCA|HKCFI|SGCA|SGHC|HCA|FCAFC|FCA|NZSC|NZCA)\s+\d{1,4}(?!\d)/gi,
    /\b(?:19|20)\d{2}\s+(?:SCC|FCA|ONCA|BCCA|QCCA)\s+\d{1,4}(?!\d)/g,
  ],
};

const ARTICLE = /^(?:\s*第\s*(?:\d{1,4}|[〇零一二兩三四五六七八九十百千]{1,7})(?:[-之]\d{1,3})?\s*[條条](?:之\d{1,3})?|\s+(?:article|section)\s+\d{1,4}[a-z]?(?:\([a-z0-9]{1,2}\)){0,2}\b)/i;
const PREFIX_ARTICLE = /\b(?:article|section)\s+\d{1,4}[a-z]?(?:\([a-z0-9]{1,2}\)){0,2}\s+(?:of\s+(?:the\s+)?)?$/i;
const LAW_NAME = /(?:[法令例]|法典|規則|條文|總則|act|code|constitution|directive|regulation[s]?|GDPR|CCPA|CPRA|PDPA|PIPEDA|APPI|FLSA|FMLA|HIPAA|ECHR)$/i;

export function publicLegalTerms(query: string, jurisdiction: LegalJurisdiction): string {
  const text = query.normalize('NFKC').slice(0, 300).replace(/https?:\/\/\S+|www\.\S+|[a-z0-9._%+-]+@[a-z0-9.-]+/gi, ' ');
  const docket = jurisdiction === 'TW' ? parseTaiwanDocket(text) : undefined;
  if (docket && ![...text.matchAll(TW_DOCKET_PATTERN)].length) return docket.query;
  const terms: Term[] = [];
  for (const entry of [topics, places.get(jurisdiction)!]) {
    for (const match of text.matchAll(entry.match)) {
      const at = match.index;
      const word = entry.canonical.get(match[0].toLowerCase())!;
      const end = at + match[0].length;
      const law = !entry.place && LAW_NAME.test(word);
      const prefix = law ? PREFIX_ARTICLE.exec(text.slice(0, at))?.[0] ?? '' : '';
      const year = law && /(?:act|regulations?)$/i.test(word) ? /^\s+(?:18|19|20)\d{2}\b/.exec(text.slice(end))?.[0] ?? '' : '';
      const article = law ? ARTICLE.exec(text.slice(end + year.length))?.[0] ?? '' : '';
      terms.push({ at: at - prefix.length, end: end + year.length + article.length, text: prefix + word + year + article, place: entry.place });
    }
  }
  for (const pattern of PUBLIC_CITATIONS[jurisdiction] ?? []) {
    for (const match of text.matchAll(pattern)) {
      terms.push({ at: match.index, end: match.index + match[0].length, text: match[0].replace(/\s+/g, ' ') });
    }
  }
  if (!terms.some(term => !term.place)) return '';
  terms.sort((a, b) => a.at - b.at || b.end - a.end);
  const words = new Set<string>();
  let last = -1;
  for (const term of terms) {
    if (term.at < last) continue;
    last = term.end;
    words.add(term.text.trim());
  }
  return [...words].join(' ');
}
