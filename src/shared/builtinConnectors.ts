import { BUILTIN_LINE_SERVER_ID, builtinLineServerConfig, builtinServerConfig } from './types';
import { asksForYoutubeWords } from './lyricsInput';
import { asksAboutLink } from './linkQuestion';
import { mentionsXPlatform } from './xHandles';
import { SITE_CONNECTOR_ROWS, siteConnectorServerId } from './siteConnectors';
import type { SiteConnectorFlag, SiteConnectorSite } from './siteConnectors';
import type { McpServerConfig } from './types';

/** Stable id/command of the opt-in connector that reaches the user's own Thunderbird. */
export const BUILTIN_THUNDERBIRD_SERVER_ID = 'builtin-thunderbird';

/**
 * i18n key the registry stores as the connector's error while Thunderbird is not running. Shared so
 * the card can tell "waiting for Thunderbird" apart from a real failure.
 */
export const THUNDERBIRD_UNAVAILABLE_ERROR = 'settings.mcp.thunderbird.unavailable';

/** Stable id/command of the in-process connector that reads X (Twitter) as the user. */
export const BUILTIN_X_SERVER_ID = 'builtin-x';

/** Stable id/command of the in-process connector for Taiwan's railways (THSR + TRA timetables and live status) and metros. */
export const BUILTIN_RAIL_SERVER_ID = 'builtin-rail';

/** Stable id/command of the in-process connector that reads PTT (www.ptt.cc) boards and posts. */
export const BUILTIN_PTT_SERVER_ID = 'builtin-ptt';

/** Stable id/command of the in-process connector for Taiwan's laws and regulations (全國法規資料庫, indexed locally). */
export const BUILTIN_TWLAW_SERVER_ID = 'builtin-twlaw';

/** Stable id/command of the in-process connector for Japan's posts on X, read through Yahoo! JAPAN Realtime Search. */
export const BUILTIN_YAHOO_REALTIME_SERVER_ID = 'builtin-yahoo-realtime';

/** Stable id/command of the in-process connector that confirms a song in LRCLIB and links to its lyrics. */
export const BUILTIN_LYRICS_SERVER_ID = 'builtin-lyrics';

/** Stable id/command of the in-process connector for the user's own mailbox (IMAP + the shared SMTP account). */
export const BUILTIN_MAIL_SERVER_ID = 'builtin-mail';

/** Stable id/command of the in-process connector for the user's calendars (.ics read, CalDAV read and write). */
export const BUILTIN_CALENDAR_SERVER_ID = 'builtin-calendar';

/** Stable id/command of the in-process connector for free machine translation (no key, no model tokens). */
export const BUILTIN_TRANSLATE_SERVER_ID = 'builtin-translate';

/** Stable id/command of the in-process connector that reads a web page's text by link. */
export const BUILTIN_PAGE_SERVER_ID = 'builtin-page';

/** Stable id/command of the connector that creates, reads and edits Office files through OfficeCLI. */
export const BUILTIN_OFFICE_SERVER_ID = 'builtin-office';

/** i18n key the registry keeps as the Office connector's error while no OfficeCLI is found. */
export const OFFICE_TOOL_MISSING_ERROR = 'settings.mcp.office.unavailable';

/**
 * Stable id/command of the in-process connector that controls Yobi itself: its default models,
 * flows, conversations, statistics, updates and restarts. Who may use it from a bot is the
 * `manage` grant, never a connector grant (`shared/botPermissions.ts`).
 */
export const BUILTIN_YOBI_SERVER_ID = 'builtin-yobi';

/** The config flag that records the user's opt-in for each built-in connector. */
export type BuiltinConnectorFlag =
  | 'lineReaderEnabled' | 'thunderbirdEnabled' | 'xConnectorEnabled' | 'taiwanRailEnabled' | 'pttConnectorEnabled' | 'mailEnabled'
  | 'calendarEnabled' | 'translateConnectorEnabled' | 'pageConnectorEnabled' | 'officeConnectorEnabled' | 'yobiConnectorEnabled'
  | 'taiwanLawEnabled' | 'yahooRealtimeEnabled' | 'lyricsConnectorEnabled' | SiteConnectorFlag;

export interface BuiltinConnector {
  id: string;
  flag: BuiltinConnectorFlag;
  /** Set for a sign-in connector from `siteConnectors.ts`: the row it was built from. */
  site?: SiteConnectorSite;
  descriptor: () => McpServerConfig;
  /** Words besides the display name that name this connector in a sentence. */
  keywords: readonly string[];
  /** For a name no keyword can carry — X is one letter — a stricter test of the whole message. */
  mentionedIn?: (text: string) => boolean;
  /**
   * Longer words that hold a keyword without meaning it (a classifier phrase holding "statute", a
   * paper calendar holding "calendar"). A two-character CJK keyword has no word edge to fence it,
   * so these are blanked out of the message before this connector's keywords are read. Each pattern
   * needs the `g` flag.
   */
  falseFriends?: readonly RegExp[];
  /**
   * Phrases that name this connector only when the message also says `name` ("Yobi's default
   * model"): on their own they are everyday words ("sklearn's default model", "check for updates on
   * an iPhone").
   */
  qualified?: { name: string; keywords: readonly string[] };
  /**
   * Reads only public data — nothing of the user's own (no sign-in, no files, no messages) — so a
   * bot may use it in a group too, still per-account grant. Every other connector stays private
   * chats only: its answers would show the owner's data to the whole group.
   */
  publicData?: true;
  /**
   * Reads any public address the model names, which is what the web switch stands for. It leaves a
   * desktop run with web switched off, goes to a group only when the owner turns it on there, and
   * `mentionedIn` brings it into the one message that matched, not the conversation: that test
   * fires on any link with words around it, and holding a connector makes every later turn an
   * agent run.
   */
  anyPage?: true;
}

/**
 * Built-in connectors are hosted by the app rather than added by URL, so none of them is in
 * `config.mcpServers`. Anything that resolves a connector id against config has to consult this
 * table as well — a built-in missing from one of those places is on in Settings and unknown there.
 */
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
    // The one-letter name never matches on its own (see connectorKeywords). "on X", in Chinese or
    // English, is read by `mentionsXPlatform`, not here: as plain keywords they skipped its
    // exclusions and took "Model X launches", "photos on an iPhone X" and "turn on X-ray".
    keywords: ['Twitter', 'tweet', 'tweets', 'x.com', '推特', 'X 平台', 'X平台'],
    mentionedIn: mentionsXPlatform,
  },
  {
    id: BUILTIN_RAIL_SERVER_ID,
    flag: 'taiwanRailEnabled',
    descriptor: () => builtinServerConfig('rail', 'Taiwan Rail'),
    // Words a rider uses about these railways and metros. "Train" is in (in Taiwan it means TRA);
    // "service run" is not — buses and flights have them too, and a match turns the message into
    // an agent run. Bare "metro" and "路線圖" are out for the same reason (Paris Métro, bus routes).
    keywords: [
      '高鐵', '高铁', '台鐵', '臺鐵', '台铁', '火車', '火车', '車次', '自強號', '莒光號', '區間車', '普悠瑪', '太魯閣號', 'THSR',
      '捷運', '捷运', '輕軌', '轻轨', '機捷', '北捷', '高捷', '中捷', '桃捷', '環狀線', '三鶯線', 'MRT',
      '车次', '自强号', '莒光号', '区间车', '普悠玛', '太鲁阁号', '机捷', '环状线', '三莺线',
    ],
    // A bus or scooter followed by "times" is a count, not a train number.
    falseFriends: [/[公汽客貨货機机校][車车]次/g],
    // Public timetables and train status only.
    publicData: true,
  },
  {
    id: BUILTIN_PTT_SERVER_ID,
    flag: 'pttConnectorEnabled',
    descriptor: () => builtinServerConfig('ptt', 'PTT'),
    // The display name already matches "PTT" in any case as a whole word ("ptt.cc" too, not
    // "HTTPTTL"); only the Chinese name needs saying. No board names.
    keywords: ['批踢踢'],
    // Public boards and posts, read signed out.
    publicData: true,
  },
  {
    id: BUILTIN_TWLAW_SERVER_ID,
    flag: 'taiwanLawEnabled',
    descriptor: () => builtinServerConfig('twlaw', 'Taiwan Law'),
    // Words for statute text itself. No bare 法律 or 法: "法律問題怎麼寫信" is a writing request, and a
    // match turns the message into an agent run with the connector open.
    keywords: ['法條', '法条', '條文', '条文', '法規', '法规', '施行細則', '施行细则', '全國法規', '全国法规', 'Taiwan law', 'Taiwanese law'],
    // The classifier before "text" or "article" and "legal" before "norms" are not statute text.
    falseFriends: [/[這这那哪一每幾几兩两某][條条]文/g, /合法[規规][範范]/g],
    // The ministry's published laws only.
    publicData: true,
  },
  {
    id: BUILTIN_YAHOO_REALTIME_SERVER_ID,
    flag: 'yahooRealtimeEnabled',
    descriptor: () => builtinServerConfig('yahoo-realtime', 'Yahoo Realtime'),
    // The service's own names and address, and how a Taiwanese or Chinese writer asks about Japan's
    // posters. Not bare "Japan" or Yahoo: a match turns the message into an agent run with it open.
    keywords: [
      'リアルタイム検索', 'Yahoo!リアルタイム', 'Yahooリアルタイム', 'Yahoo リアルタイム', 'Yahoo realtime', 'search.yahoo.co.jp',
      '日本推特', '日本的推特', '日本網友', '日本网友', '日本推友',
    ],
    // Public posts, read signed out.
    publicData: true,
  },
  {
    id: BUILTIN_LYRICS_SERVER_ID,
    flag: 'lyricsConnectorEnabled',
    descriptor: () => builtinServerConfig('lyrics', 'Lyrics'),
    // Asking for a song's words names this job whatever the song: "give me the lyrics of heaven jennie".
    keywords: ['歌詞', '歌词', 'lyrics', 'lyric', 'LRCLIB'],
    mentionedIn: asksForYoutubeWords,
    // Song text is delivered directly to the listener.
    publicData: true,
  },
  {
    id: BUILTIN_MAIL_SERVER_ID,
    flag: 'mailEnabled',
    descriptor: () => builtinServerConfig('mail', 'Mail'),
    // Words for the user's own mailbox only. "email", "mail", "信件" and "郵件" are out: "write an
    // email to the client" is a writing request, and a match turns the message into an agent run
    // with the mailbox open.
    keywords: ['信箱', '收件匣', '收件箱', '邮箱', 'Gmail', 'inbox'],
    // A support desk's address is someone else's mailbox: "write to the support mailbox" is a writing request.
    falseFriends: [/客服(?:信箱|邮箱|郵箱)/g],
  },
  {
    id: BUILTIN_CALENDAR_SERVER_ID,
    flag: 'calendarEnabled',
    descriptor: () => builtinServerConfig('calendar', 'Calendar'),
    // The display name already matches "calendar". "行程" and "schedule" are out: travel plans and
    // timetables use them, and a match turns the message into an agent run with the calendar open.
    keywords: ['行事曆', '日曆', '行事历', '日历'],
    // Paper calendars are not the user's calendar.
    falseFriends: [/日[曆历][紙纸]/g],
  },
  {
    id: BUILTIN_TRANSLATE_SERVER_ID,
    flag: 'translateConnectorEnabled',
    // Not plain "Translate", and no "翻譯" below: a name is a keyword, and a match turns "translate
    // this sentence" into an agent run, for everyone, since this one is on by default. The extensions
    // stand in for "SRT", which also answers for a question about the format. It is in every run's
    // catalog anyway, for the agent to reach for by itself.
    descriptor: () => builtinServerConfig('translate', 'Free Translate'),
    keywords: ['免費翻譯', '免费翻译', 'free translation', '字幕檔', '字幕文件', 'subtitle file', '.srt', '.vtt'],
  },
  {
    id: BUILTIN_PAGE_SERVER_ID,
    flag: 'pageConnectorEnabled',
    descriptor: () => builtinServerConfig('page', 'Page Reader'),
    // No bare 內文 or 新聞: a match turns the message into an agent run, and it is on by default. Its
    // title counts as a keyword too: "讀取網頁" asks for exactly this job, a bare 網頁 never wakes it. A link
    // with words around it is what names it otherwise.
    keywords: ['讀取網頁', '读取网页', 'page reader', '通用網頁讀取', '通用网页读取', '取得內文', '获取正文', '網頁內文', '网页内文', '新聞內文', '新聞全文', '文章全文'],
    mentionedIn: asksAboutLink,
    // Public pages, read signed out, public addresses only.
    publicData: true,
    anyPage: true,
  },
  {
    id: BUILTIN_OFFICE_SERVER_ID,
    flag: 'officeConnectorEnabled',
    descriptor: () => builtinServerConfig('office', 'Office'),
    // File types and the programs' names. No bare "Word" or "表格": "in a word", "做個表格" (a Markdown
    // table) are not about a file, and a match turns the message into an agent run.
    keywords: [
      'Excel', 'PowerPoint', '.xlsx', '.docx', '.pptx', 'xlsx', 'docx', 'pptx', '試算表', '电子表格', '工作表', '簡報檔', '演示文稿',
      'Word 檔', 'Word檔', 'Word 文件', 'Word文件', 'Word 文档', 'Word文档',
    ],
  },
  {
    id: BUILTIN_YOBI_SERVER_ID,
    flag: 'yobiConnectorEnabled',
    // Not plain "Yobi": a LINE PC message starts with the name, and a match declares the connector
    // in every one of them. Phrases about Yobi's own settings only; it is in every run's catalog
    // anyway, so "關掉早上的流程" reaches it without a keyword.
    descriptor: () => builtinServerConfig('yobi', 'Yobi Control'),
    keywords: ['Yobi 設定', 'Yobi設定', 'Yobi 设置', 'Yobi设置', 'Yobi settings', '重新啟動 Yobi', '重啟 Yobi', '重启 Yobi', 'restart Yobi'],
    // Everyday phrases on their own ("how to check for updates on an iPhone", "sklearn's default
    // model"), so they count only beside the name.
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
  })),
];

/** Built-in connectors carry Yobi's own translated titles (i18n keys); their stored names are English ids. */
export const BUILTIN_CONNECTOR_TITLES: Readonly<Record<string, string>> = {
  [BUILTIN_LINE_SERVER_ID]: 'settings.mcp.line.title',
  [BUILTIN_THUNDERBIRD_SERVER_ID]: 'settings.mcp.thunderbird.title',
  [BUILTIN_X_SERVER_ID]: 'settings.mcp.x.title',
  [BUILTIN_RAIL_SERVER_ID]: 'settings.mcp.rail.title',
  [BUILTIN_PTT_SERVER_ID]: 'settings.mcp.ptt.title',
  [BUILTIN_TWLAW_SERVER_ID]: 'settings.mcp.twlaw.title',
  [BUILTIN_YAHOO_REALTIME_SERVER_ID]: 'settings.mcp.yahooRealtime.title',
  [BUILTIN_LYRICS_SERVER_ID]: 'settings.mcp.lyrics.title',
  [BUILTIN_MAIL_SERVER_ID]: 'settings.mcp.mail.title',
  [BUILTIN_CALENDAR_SERVER_ID]: 'settings.mcp.calendar.title',
  [BUILTIN_TRANSLATE_SERVER_ID]: 'settings.mcp.translate.title',
  [BUILTIN_PAGE_SERVER_ID]: 'settings.mcp.page.title',
  [BUILTIN_OFFICE_SERVER_ID]: 'settings.mcp.office.title',
  [BUILTIN_YOBI_SERVER_ID]: 'settings.mcp.yobi.title',
  ...Object.fromEntries(SITE_CONNECTOR_ROWS.map((row) => [siteConnectorServerId(row.site), row.keys.title])),
};

/** The connectors a bot may use outside a private chat (see `publicData`). */
export const PUBLIC_DATA_CONNECTOR_IDS: readonly string[] = BUILTIN_CONNECTORS.filter((c) => c.publicData).map((c) => c.id);

export function findBuiltinConnector(id: string): BuiltinConnector | undefined {
  return BUILTIN_CONNECTORS.find((connector) => connector.id === id);
}

/** The connectors that read any public address (see `anyPage`). */
export const ANY_PAGE_CONNECTOR_IDS: readonly string[] = BUILTIN_CONNECTORS.filter((c) => c.anyPage).map((c) => c.id);

export function readsAnyPage(id: string): boolean {
  return ANY_PAGE_CONNECTOR_IDS.includes(id);
}

/** The built-in a `builtin://…` URL names; the chat surfaces know a connector by its URL. */
export function findBuiltinConnectorByUrl(url: string): BuiltinConnector | undefined {
  const target = (url ?? '').trim().toLowerCase();
  return BUILTIN_CONNECTORS.find((connector) => connector.descriptor().url === target);
}
