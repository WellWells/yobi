const DISTRICTS = '臺北 士林 新北 桃園 新竹 苗栗 臺中 南投 彰化 雲林 嘉義 臺南 高雄 橋頭 屏東 宜蘭 花蓮 臺東 基隆 澎湖 金門 連江'.split(' ');
const BRANCHES = ['臺中', '臺南', '高雄', '花蓮', '金門'];
const COURTS = [
  ...DISTRICTS.map(city => {
    const full = (city === '金門' || city === '連江' ? '福建' : '臺灣') + city + '地方法院';
    return { full, short: city + '地院', names: [full, city + '地方法院', city + '地院'] };
  }),
  ...BRANCHES.map(city => {
    const full = (city === '金門' ? '福建' : '臺灣') + '高等法院' + city + '分院';
    return { full, short: full, names: [full, '高等法院' + city + '分院', city + '高分院'] };
  }),
  ...['憲法法庭', '最高法院', '最高行政法院', '臺北高等行政法院', '臺中高等行政法院', '高雄高等行政法院',
    '臺灣高等法院', '臺灣高雄少年及家事法院', '智慧財產及商業法院', '智慧財產法院', '懲戒法院'].map(full => (
    { full, short: full, names: [full, full.replace(/^臺灣/, '')] }
  )),
];
export const PUBLIC_COURT_NAMES = [...new Set(COURTS.flatMap(c => c.names.flatMap(name => [name, name.replaceAll('臺', '台')])))];

const TYPES = [
  '台上大|台抗大|台上|台抗|台非|台覆|台再|台聲|台簡上|台簡抗|台附民|台抗字|台上更',
  '上更一|上更二|上更三|上更|上重訴|重上更一|重上|重訴|上易|簡上|小上|上訴|上訴易|訴|易|簡|上|抗|再|自|附民|交簡|交訴|交上訴|交上易',
  '婚|家婚聲|家繼訴|家繼簡|家親聲|家非|家護|家事聲|家上|家訴|親|繼|養|婚上|消債更|消債清|消債抗|消債職聲免|消債聲免',
  '勞上|勞上易|勞訴|勞簡|勞簡上|勞小|勞補|勞調|勞執|智訴|智簡|智易|民專訴|民著訴|民商訴|行專訴|行商訴|商訴|商暫',
  '憲判|憲裁|憲裁定|判|裁|救|執|司執|執助|執事聲|司促|促|司票|小|簡抗|審訴|審易|審簡|金訴|金簡|國|國賠|聲|聲再|聲字|補|醫|建|保險|選|選訴',
].join('|').split('|').map(type => type.replaceAll('台', '[台臺]')).sort((a, b) => b.length - a.length).join('|');
export const TW_DOCKET_PATTERN = new RegExp('(?<!\\d)(\\d{1,3})\\s*年(?:度)?\\s*(' + TYPES + ')\\s*字\\s*第\\s*(\\d{1,6})\\s*號', 'g');
const COMPACT = new RegExp('(?<![\\dA-Za-z])(\\d{1,3})\\s*(' + TYPES + ')\\s*(\\d{1,6})(?![\\dA-Za-z])', 'g');

export interface TaiwanDocket {
  year: string;
  type: string;
  number: string;
  court?: string;
  document?: string;
  search: string;
  query: string;
}

function fold(value: string): string {
  return value.replaceAll('台', '臺').replace(/\s/g, '');
}

export function parseTaiwanDocket(value: string): TaiwanDocket | undefined {
  return parseTaiwanDockets(value)[0];
}

export function parseTaiwanDockets(value: string): TaiwanDocket[] {
  const text = value.normalize('NFKC');
  const matches = [...text.matchAll(TW_DOCKET_PATTERN), ...text.matchAll(COMPACT)].sort((a, b) => a.index - b.index);
  const result: TaiwanDocket[] = [];
  let previousEnd = 0;
  for (const match of matches) {
    if (match.index < previousEnd) continue;
    const prefix = text.slice(previousEnd, match.index);
    const after = text.slice(match.index + match[0].length);
    const document = /^\s*((?:民事|刑事|行政|家事)?(?:判決|裁定))/.exec(after)?.[1];
    const docket = docketFromMatch(match, fold(prefix), document);
    previousEnd = match.index + match[0].length;
    if (!result.some(item => item.query === docket.query)) result.push(docket);
    if (result.length === 3) break;
  }
  return result;
}

function docketFromMatch(match: RegExpExecArray, textBeforeNumber: string, document?: string): TaiwanDocket {
  const [, year, type, number] = match;
  const court = COURTS.flatMap(item => item.names.map(name => ({ item, at: textBeforeNumber.lastIndexOf(name), name })))
    .filter(candidate => candidate.at >= 0)
    .sort((a, b) => (b.at + b.name.length) - (a.at + a.name.length) || b.name.length - a.name.length)[0]?.item;
  const compact = year + type + number;
  return {
    year, type, number, court: court?.full, document,
    search: court && court.full !== '憲法法庭' ? court.short + compact : compact,
    query: [court?.full, year + '年度' + type + '字第' + number + '號' + (document ?? '')].filter(Boolean).join(' '),
  };
}

export function isRequestedDocket(docket: TaiwanDocket, id: string, title: string): boolean {
  const [, year, type, number] = id.split(',');
  if (docket.year !== year || fold(docket.type) !== fold(type ?? '') || docket.number !== number) return false;
  return !docket.court || parseTaiwanDocket(title)?.court === docket.court;
}
