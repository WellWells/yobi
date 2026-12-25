import { asksAboutTaiwanLife, asksAboutTaiwanShare, inAnySentence } from './taiwanIntent';
import { BUILTIN_LINE_SERVER_ID, builtinLineServerConfig, builtinServerConfig } from './types';
import { asksForYoutubeWords } from './lyricsInput';
import { asksAboutLink } from './linkQuestion';
import { asksForYoutubeVideos } from './linkSites/youtubeSearchLinks';
import { mentionsXPlatform } from './xHandles';
import { SITE_CONNECTOR_ROWS, siteConnectorServerId } from './siteConnectors';
import type { SiteConnectorFlag, SiteConnectorSite } from './siteConnectors';
import type { McpServerConfig, SiteAccount } from './types';

export const BUILTIN_THUNDERBIRD_SERVER_ID = 'builtin-thunderbird';

export const THUNDERBIRD_UNAVAILABLE_ERROR = 'settings.mcp.thunderbird.unavailable';

export const BUILTIN_X_SERVER_ID = 'builtin-x';

export const BUILTIN_RAIL_SERVER_ID = 'builtin-rail';

export const BUILTIN_PTT_SERVER_ID = 'builtin-ptt';

export const BUILTIN_TWLAW_SERVER_ID = 'builtin-twlaw';

export const BUILTIN_TWSTOCK_SERVER_ID = 'builtin-twstock';

export const BUILTIN_TWLIFE_SERVER_ID = 'builtin-twlife';

export const BUILTIN_TWCOMPANY_SERVER_ID = 'builtin-twcompany';

export const BUILTIN_YAHOO_REALTIME_SERVER_ID = 'builtin-yahoo-realtime';

export const BUILTIN_LYRICS_SERVER_ID = 'builtin-lyrics';

export const BUILTIN_MAPS_SERVER_ID = 'builtin-maps';

export const BUILTIN_YOUTUBE_SERVER_ID = 'builtin-youtube';

export const BUILTIN_MAIL_SERVER_ID = 'builtin-mail';

export const BUILTIN_CALENDAR_SERVER_ID = 'builtin-calendar';

export const BUILTIN_TRANSLATE_SERVER_ID = 'builtin-translate';

export const BUILTIN_PAGE_SERVER_ID = 'builtin-page';

export const BUILTIN_OFFICE_SERVER_ID = 'builtin-office';

export const OFFICE_TOOL_MISSING_ERROR = 'settings.mcp.office.unavailable';

export const BUILTIN_YOBI_SERVER_ID = 'builtin-yobi';

export type BuiltinConnectorFlag =
  | 'lineReaderEnabled' | 'thunderbirdEnabled' | 'xConnectorEnabled' | 'taiwanRailEnabled' | 'pttConnectorEnabled' | 'mailEnabled'
  | 'calendarEnabled' | 'translateConnectorEnabled' | 'pageConnectorEnabled' | 'officeConnectorEnabled' | 'yobiConnectorEnabled'
  | 'taiwanStockEnabled' | 'taiwanLifeEnabled' | 'taiwanCompanyEnabled'
  | 'taiwanLawEnabled' | 'yahooRealtimeEnabled' | 'lyricsConnectorEnabled' | 'mapsConnectorEnabled' | 'youtubeConnectorEnabled' | SiteConnectorFlag;

export interface BuiltinConnector {
  id: string;
  flag: BuiltinConnectorFlag;
  site?: SiteConnectorSite;
  descriptor: () => McpServerConfig;
  keywords: readonly string[];
  mentionedIn?: (text: string) => boolean;
  falseFriends?: readonly RegExp[];
  qualified?: { name: string; keywords: readonly string[] };
  publicData?: true;
  anyPage?: true;
  botBundle?: BotBundle;
}

export type BotBundle = 'chat' | 'web' | 'agent' | 'download';

export const BUILTIN_CONNECTORS: readonly BuiltinConnector[] = [
  { id: BUILTIN_LINE_SERVER_ID, flag: 'lineReaderEnabled', descriptor: builtinLineServerConfig, keywords: [] },
  {
    id: BUILTIN_THUNDERBIRD_SERVER_ID,
    flag: 'thunderbirdEnabled',
    descriptor: () => builtinServerConfig('thunderbird', 'Thunderbird'),
    keywords: ['雷鳥', '雷鸟'],
  },
  {
    id: BUILTIN_X_SERVER_ID,
    flag: 'xConnectorEnabled',
    descriptor: () => builtinServerConfig('x', 'X'),
    keywords: ['Twitter', 'tweet', 'tweets', 'x.com', '推特', 'X 平台', 'X平台'],
    mentionedIn: mentionsXPlatform,
    botBundle: 'download',
  },
  {
    id: BUILTIN_RAIL_SERVER_ID,
    flag: 'taiwanRailEnabled',
    descriptor: () => builtinServerConfig('rail', 'Taiwan Rail'),
    keywords: [
      '高鐵', '高铁', '台鐵', '臺鐵', '台铁', '火車', '火车', '車次', '自強號', '莒光號', '區間車', '普悠瑪', '太魯閣號', 'THSR',
      '捷運', '捷运', '輕軌', '轻轨', '機捷', '北捷', '高捷', '中捷', '桃捷', '環狀線', '三鶯線', 'MRT',
      '车次', '自强号', '莒光号', '区间车', '普悠玛', '太鲁阁号', '机捷', '环状线', '三莺线',
    ],
    falseFriends: [/[公汽客貨货機机校][車车]次/g],
    publicData: true,
    botBundle: 'chat',
  },
  {
    id: BUILTIN_PTT_SERVER_ID,
    flag: 'pttConnectorEnabled',
    descriptor: () => builtinServerConfig('ptt', 'PTT'),
    keywords: ['批踢踢'],
    publicData: true,
    botBundle: 'chat',
  },
  {
    id: BUILTIN_TWLAW_SERVER_ID,
    flag: 'taiwanLawEnabled',
    descriptor: () => builtinServerConfig('twlaw', 'Taiwan Law'),
    keywords: ['法條', '法条', '條文', '条文', '法規', '法规', '施行細則', '施行细则', '全國法規', '全国法规', 'Taiwan law', 'Taiwanese law'],
    falseFriends: [/[這这那哪一每幾几兩两某][條条]文/g, /合法[規规][範范]/g],
    publicData: true,
    botBundle: 'chat',
  },
  {
    id: BUILTIN_TWSTOCK_SERVER_ID,
    flag: 'taiwanStockEnabled',
    descriptor: () => builtinServerConfig('twstock', 'Taiwan Stocks'),
    keywords: ['證交所', '證券交易所', '櫃買中心'],
    mentionedIn: (text) => inAnySentence(text, asksAboutTaiwanShare),
    publicData: true,
    botBundle: 'chat',
  },
  {
    id: BUILTIN_TWLIFE_SERVER_ID,
    flag: 'taiwanLifeEnabled',
    descriptor: () => builtinServerConfig('twlife', 'Taiwan Daily Life'),
    keywords: [],
    mentionedIn: (text) => inAnySentence(text, asksAboutTaiwanLife),
    publicData: true,
    botBundle: 'chat',
  },
  {
    id: BUILTIN_TWCOMPANY_SERVER_ID,
    flag: 'taiwanCompanyEnabled',
    descriptor: () => builtinServerConfig('twcompany', 'Taiwan Company Check'),
    keywords: ['統一編號', '统一编号', '統編', '稅籍', '税籍', '拒絕往來廠商', '拒绝往来厂商'],
    publicData: true,
    botBundle: 'chat',
  },
  {
    id: BUILTIN_YAHOO_REALTIME_SERVER_ID,
    flag: 'yahooRealtimeEnabled',
    descriptor: () => builtinServerConfig('yahoo-realtime', 'Yahoo Realtime'),
    keywords: [
      'リアルタイム検索', 'Yahoo!リアルタイム', 'Yahooリアルタイム', 'Yahoo リアルタイム', 'Yahoo realtime', 'search.yahoo.co.jp',
      '日本推特', '日本的推特', '日本網友', '日本网友', '日本推友',
    ],
    publicData: true,
    botBundle: 'chat',
  },
  {
    id: BUILTIN_LYRICS_SERVER_ID,
    flag: 'lyricsConnectorEnabled',
    descriptor: () => builtinServerConfig('lyrics', 'Lyrics'),
    keywords: ['歌詞', '歌词', 'lyrics', 'lyric', 'LRCLIB'],
    mentionedIn: asksForYoutubeWords,
    publicData: true,
    botBundle: 'chat',
  },
  {
    id: BUILTIN_MAPS_SERVER_ID,
    flag: 'mapsConnectorEnabled',
    descriptor: () => builtinServerConfig('maps', 'Google Maps'),
    keywords: ['Google 地圖', 'Google地圖', 'Google 地图', 'Google地图', 'GoogleMaps', 'Google Map', '谷歌地圖', '谷歌地图'],
    publicData: true,
    botBundle: 'chat',
  },
  {
    id: BUILTIN_YOUTUBE_SERVER_ID,
    flag: 'youtubeConnectorEnabled',
    descriptor: () => builtinServerConfig('youtube', 'YouTube Search'),
    keywords: ['search YouTube', 'searched YouTube'],
    qualified: {
      name: 'YouTube',
      keywords: ['搜尋', '搜索', '留言', '评论', '最新影片', '最新视频', '熱門影片', '热门视频', 'comments', 'latest video', 'latest videos'],
    },
    mentionedIn: asksForYoutubeVideos,
    publicData: true,
    botBundle: 'chat',
  },
  {
    id: BUILTIN_MAIL_SERVER_ID,
    flag: 'mailEnabled',
    descriptor: () => builtinServerConfig('mail', 'Mail'),
    keywords: ['信箱', '收件匣', '收件箱', '邮箱', 'Gmail', 'inbox'],
    falseFriends: [/客服(?:信箱|邮箱|郵箱)/g],
  },
  {
    id: BUILTIN_CALENDAR_SERVER_ID,
    flag: 'calendarEnabled',
    descriptor: () => builtinServerConfig('calendar', 'Calendar'),
    keywords: ['行事曆', '日曆', '行事历', '日历'],
    falseFriends: [/日[曆历][紙纸]/g],
  },
  {
    id: BUILTIN_TRANSLATE_SERVER_ID,
    flag: 'translateConnectorEnabled',
    descriptor: () => builtinServerConfig('translate', 'Free Translate'),
    keywords: ['免費翻譯', '免费翻译', 'free translation', '字幕檔', '字幕文件', 'subtitle file', '.srt', '.vtt'],
    botBundle: 'chat',
  },
  {
    id: BUILTIN_PAGE_SERVER_ID,
    flag: 'pageConnectorEnabled',
    descriptor: () => builtinServerConfig('page', 'Page Reader'),
    keywords: ['讀取網頁', '读取网页', 'page reader', '通用網頁讀取', '通用网页读取', '取得內文', '获取正文', '網頁內文', '网页内文', '新聞內文', '新聞全文', '文章全文'],
    mentionedIn: asksAboutLink,
    publicData: true,
    anyPage: true,
    botBundle: 'web',
  },
  {
    id: BUILTIN_OFFICE_SERVER_ID,
    flag: 'officeConnectorEnabled',
    descriptor: () => builtinServerConfig('office', 'Office'),
    keywords: [
      'Excel', 'PowerPoint', '.xlsx', '.docx', '.pptx', 'xlsx', 'docx', 'pptx', '試算表', '电子表格', '工作表', '簡報檔', '演示文稿',
      'Word 檔', 'Word檔', 'Word 文件', 'Word文件', 'Word 文档', 'Word文档',
    ],
    botBundle: 'agent',
  },
  {
    id: BUILTIN_YOBI_SERVER_ID,
    flag: 'yobiConnectorEnabled',
    descriptor: () => builtinServerConfig('yobi', 'Yobi Control'),
    keywords: ['Yobi 設定', 'Yobi設定', 'Yobi 设置', 'Yobi设置', 'Yobi settings', '重新啟動 Yobi', '重啟 Yobi', '重启 Yobi', 'restart Yobi', 'LINE PC Bot'],
    qualified: {
      name: 'Yobi',
      keywords: ['預設模型', '预设模型', '默认模型', 'default model', '檢查更新', '检查更新', '重設統計', '重置统计'],
    },
  },
  ...SITE_CONNECTOR_ROWS.map((row): BuiltinConnector => ({
    id: siteConnectorServerId(row.site),
    flag: row.flag,
    descriptor: () => builtinServerConfig(row.site, row.label),
    keywords: row.keywords,
    site: row.site,
    botBundle: 'download',
  })),
];

export const BUILTIN_CONNECTOR_TITLES: Readonly<Record<string, string>> = {
  [BUILTIN_LINE_SERVER_ID]: 'settings.mcp.line.title',
  [BUILTIN_THUNDERBIRD_SERVER_ID]: 'settings.mcp.thunderbird.title',
  [BUILTIN_X_SERVER_ID]: 'settings.mcp.x.title',
  [BUILTIN_RAIL_SERVER_ID]: 'settings.mcp.rail.title',
  [BUILTIN_PTT_SERVER_ID]: 'settings.mcp.ptt.title',
  [BUILTIN_TWLAW_SERVER_ID]: 'settings.mcp.twlaw.title',
  [BUILTIN_TWSTOCK_SERVER_ID]: 'settings.mcp.twstock.title',
  [BUILTIN_TWLIFE_SERVER_ID]: 'settings.mcp.twlife.title',
  [BUILTIN_TWCOMPANY_SERVER_ID]: 'settings.mcp.twcompany.title',
  [BUILTIN_YAHOO_REALTIME_SERVER_ID]: 'settings.mcp.yahooRealtime.title',
  [BUILTIN_LYRICS_SERVER_ID]: 'settings.mcp.lyrics.title',
  [BUILTIN_MAPS_SERVER_ID]: 'settings.mcp.maps.title',
  [BUILTIN_YOUTUBE_SERVER_ID]: 'settings.mcp.youtube.title',
  [BUILTIN_MAIL_SERVER_ID]: 'settings.mcp.mail.title',
  [BUILTIN_CALENDAR_SERVER_ID]: 'settings.mcp.calendar.title',
  [BUILTIN_TRANSLATE_SERVER_ID]: 'settings.mcp.translate.title',
  [BUILTIN_PAGE_SERVER_ID]: 'settings.mcp.page.title',
  [BUILTIN_OFFICE_SERVER_ID]: 'settings.mcp.office.title',
  [BUILTIN_YOBI_SERVER_ID]: 'settings.mcp.yobi.title',
  ...Object.fromEntries(SITE_CONNECTOR_ROWS.map((row) => [siteConnectorServerId(row.site), row.keys.title])),
};

export const PUBLIC_DATA_CONNECTOR_IDS: readonly string[] = BUILTIN_CONNECTORS.filter((c) => c.publicData).map((c) => c.id);

export function bundledConnectorIds(bundle: BotBundle): string[] {
  return BUILTIN_CONNECTORS.filter((c) => c.botBundle === bundle).map((c) => c.id);
}

export function botBundleOf(id: string): BotBundle | undefined {
  return findBuiltinConnector(id)?.botBundle;
}

export const DOWNLOADER_CONNECTOR_IDS: readonly string[] = bundledConnectorIds('download');

export function siteAccountServerId(site: SiteAccount): string {
  return site === 'x' ? BUILTIN_X_SERVER_ID : siteConnectorServerId(site);
}

export function findBuiltinConnector(id: string): BuiltinConnector | undefined {
  return BUILTIN_CONNECTORS.find((connector) => connector.id === id);
}

export type ConnectorRef = Pick<McpServerConfig, 'id' | 'name'>;

export function connectorTitle(server: ConnectorRef, t: (key: string) => string): string {
  const key = BUILTIN_CONNECTOR_TITLES[server.id];
  return key ? t(key) : server.name;
}

export function connectorToolTitle(serverId: string, tool: { name: string; title?: string }, t: (key: string) => string): string {
  if (findBuiltinConnector(serverId)) {
    const title = t(`settings.mcp.tool.${tool.name}`);
    if (title !== `settings.mcp.tool.${tool.name}`) return title;
  }
  return tool.title || tool.name;
}

export const ANY_PAGE_CONNECTOR_IDS: readonly string[] = BUILTIN_CONNECTORS.filter((c) => c.anyPage).map((c) => c.id);

export function readsAnyPage(id: string): boolean {
  return ANY_PAGE_CONNECTOR_IDS.includes(id);
}

export function findBuiltinConnectorByUrl(url: string): BuiltinConnector | undefined {
  const target = (url ?? '').trim().toLowerCase();
  return BUILTIN_CONNECTORS.find((connector) => connector.descriptor().url === target);
}
