import React from 'react';
import {
  MoonStar, ReceiptText, TabletSmartphone, Tags, Terminal, Globe, MessageSquare, Clipboard, Timer, Bell, Camera, Bot, Rss, OctagonX, StickyNote, ListTree, Repeat, IterationCcw, Split, Merge, Cpu, Webhook, MonitorPlay, ListVideo, Film, MonitorDown, Rocket, Braces, Power, RotateCcw, AppWindow, SquareCode, SquareX, FilePen, FileText, Share2, FolderOpen, Inbox, Mail, Trash, Type, TrendingUp, ArrowRightLeft, Cloud, Wind, CalendarDays, Download, Dices, ArrowRightFromLine, SkipForward, Search, MapPin, Microscope, GitCompare, MessagesSquare, MessageSquareQuote, MessageSquareText, MessageCircle, Flame, SquarePlay, Plug, Newspaper,
} from 'lucide-react';
import { XIcon } from '../../../config/brandIcons';
import type { SkillType } from '../../../../../shared/types';
import type { SkillConfigProps, SkillConfigEditorMap } from './types';
import { ShellConfig } from './ShellConfig';
import { RunConfig } from './RunConfig';
import { BrowserConfig } from './BrowserConfig';
import { BrowserOpenConfig } from './BrowserOpenConfig';
import { BrowserJsConfig } from './BrowserJsConfig';
import { BrowserCloseConfig } from './BrowserCloseConfig';
import { LlmConfig } from './LlmConfig';
import { ClipboardConfig } from './ClipboardConfig';
import { DelayConfig } from './DelayConfig';
import { declaredForm } from './DeclaredForm';
import { NotifyConfig } from './NotifyConfig';
import { ScreenCaptureConfig } from './ScreenCaptureConfig';
import { ShareConfig } from './ShareConfig';
import { BotConfig } from './BotConfig';
import { RssConfig } from './RssConfig';
import { StopConfig } from './StopConfig';
import { CommentConfig } from './CommentConfig';
import { ScraperConfig } from './ScraperConfig';
import { SearchConfig } from './SearchConfig';
import { ResearchConfig } from './ResearchConfig';
import { GmapReviewsConfig } from './GmapReviewsConfig';
import { LineReadConfig } from './LineReadConfig';
import { LineSendConfig } from './LineSendConfig';
import { TelegramReadConfig } from './TelegramReadConfig';
import { McpConfig } from './McpConfig';
import { LoopConfig } from './LoopConfig';
import { IfConfig } from './IfConfig';
import { SysInfoConfig } from './SysInfoConfig';
import { HttpConfig } from './HttpConfig';
import { YoutubeConfig } from './YoutubeConfig';
import { YoutubeSubsConfig } from './YoutubeSubsConfig';
import { YoutubeDownloadConfig } from './YoutubeDownloadConfig';
import { XPostsConfig } from './XPostsConfig';
import { XThreadConfig } from './XThreadConfig';
import { XMediaConfig } from './XMediaConfig';
import { XTrendsConfig } from './XTrendsConfig';
import { PttBoardConfig } from './PttBoardConfig';
import { JsConfig } from './JsConfig';
import { PowerConfig } from './PowerConfig';
import { FileWriteConfig } from './FileWriteConfig';
import { FileReadConfig } from './FileReadConfig';
import { FileListConfig } from './FileListConfig';
import { FileDeleteConfig } from './FileDeleteConfig';
import { EmailSendConfig } from './EmailSendConfig';
import { TextConfig } from './TextConfig';
import { TranslateConfig } from './TranslateConfig';
import { Languages, Sticker } from 'lucide-react';
import { StickerStoreConfig } from './StickerStoreConfig';
import { StockConfig } from './StockConfig';
import { ForexConfig } from './ForexConfig';
import { WeatherConfig } from './WeatherConfig';
import { AirQualityConfig } from './AirQualityConfig';
import { CalendarConfig } from './CalendarConfig';
import { MailFetchConfig } from './MailFetchConfig';
import { AlmanacConfig } from './AlmanacConfig';
import { TwInvoiceConfig } from './TwInvoiceConfig';
import { AppStoreConfig } from './AppStoreConfig';
import { PriceSearchConfig } from './PriceSearchConfig';
import { FileDownloadConfig } from './FileDownloadConfig';
import { RandomConfig } from './RandomConfig';
import { OnChangeConfig } from './OnChangeConfig';
import { SKILL_CATEGORY, DANGER_SKILLS, type SkillCategoryKey } from '../skillCatalog';

const NoConfig: React.FC<SkillConfigProps> = () => null;

export const STEP_CONFIG_EDITOR: SkillConfigEditorMap = {
  shell: ShellConfig,
  run: RunConfig,
  js: JsConfig,
  browser: BrowserConfig,
  browser_open: BrowserOpenConfig,
  browser_js: BrowserJsConfig,
  browser_close: BrowserCloseConfig,
  llm: LlmConfig,
  clipboard: ClipboardConfig,
  delay: DelayConfig,
  notify: NotifyConfig,
  capture: ScreenCaptureConfig,
  share: ShareConfig,
  bot: BotConfig,
  rss: RssConfig,
  stop: StopConfig,
  comment: CommentConfig,
  scraper: ScraperConfig,
  search: SearchConfig,
  research: ResearchConfig,
  gmap_reviews: GmapReviewsConfig,
  line_read: LineReadConfig,
  line_send: LineSendConfig,
  telegram_read: TelegramReadConfig,
  mcp: McpConfig,
  loop: LoopConfig,
  end_loop: NoConfig,
  if: IfConfig,
  end_if: NoConfig,
  on_change: OnChangeConfig,
  break: NoConfig,
  continue: NoConfig,
  sysinfo: SysInfoConfig,
  http: HttpConfig,
  youtube: YoutubeConfig,
  youtube_subs: YoutubeSubsConfig,
  youtube_info: declaredForm('youtube_info'),
  youtube_download: YoutubeDownloadConfig,
  sticker_store: StickerStoreConfig,
  x_posts: XPostsConfig,
  x_thread: XThreadConfig,
  x_trends: XTrendsConfig,
  x_media: XMediaConfig,
  ptt_board: PttBoardConfig,
  power: PowerConfig,
  restart_app: NoConfig,
  file_write: FileWriteConfig,
  file_read: FileReadConfig,
  file_list: FileListConfig,
  file_delete: FileDeleteConfig,
  file_download: FileDownloadConfig,
  email_send: EmailSendConfig,
  text: TextConfig,
  translate: TranslateConfig,
  stock: StockConfig,
  forex: ForexConfig,
  weather: WeatherConfig,
  air_quality: AirQualityConfig,
  calendar: CalendarConfig,
  mail_fetch: MailFetchConfig,
  almanac: AlmanacConfig,
  tw_invoice: TwInvoiceConfig,
  app_store: AppStoreConfig,
  price_search: PriceSearchConfig,
  random: RandomConfig,
};

export const SKILL_ICON: Record<SkillType, React.ReactNode> = {
  shell: <Terminal size={14} />,
  run: <Rocket size={14} />,
  js: <Braces size={14} />,
  browser: <Globe size={14} />,
  browser_open: <AppWindow size={14} />,
  browser_js: <SquareCode size={14} />,
  browser_close: <SquareX size={14} />,
  llm: <MessageSquare size={14} />,
  clipboard: <Clipboard size={14} />,
  delay: <Timer size={14} />,
  notify: <Bell size={14} />,
  capture: <Camera size={14} />,
  share: <Share2 size={14} />,
  bot: <Bot size={14} />,
  rss: <Rss size={14} />,
  stop: <OctagonX size={14} />,
  comment: <StickyNote size={14} />,
  scraper: <ListTree size={14} />,
  search: <Search size={14} />,
  research: <Microscope size={14} />,
  gmap_reviews: <MapPin size={14} />,
  line_read: <MessagesSquare size={14} />,
  line_send: <MessageCircle size={14} />,
  telegram_read: <MessageSquareText size={14} />,
  mcp: <Plug size={14} />,
  loop: <Repeat size={14} />,
  end_loop: <IterationCcw size={14} />,
  if: <Split size={14} />,
  end_if: <Merge size={14} />,
  on_change: <GitCompare size={14} />,
  break: <ArrowRightFromLine size={14} />,
  continue: <SkipForward size={14} />,
  sysinfo: <Cpu size={14} />,
  http: <Webhook size={14} />,
  youtube: <MonitorPlay size={14} />,
  youtube_subs: <ListVideo size={14} />,
  youtube_info: <Film size={14} />,
  youtube_download: <MonitorDown size={14} />,
  sticker_store: <Sticker size={14} />,
  x_posts: <XIcon size={14} />,
  x_thread: <MessageSquareQuote size={14} />,
  x_trends: <Flame size={14} />,
  x_media: <SquarePlay size={14} />,
  ptt_board: <Newspaper size={14} />,
  power: <Power size={14} />,
  restart_app: <RotateCcw size={14} />,
  file_write: <FilePen size={14} />,
  file_read: <FileText size={14} />,
  file_list: <FolderOpen size={14} />,
  file_delete: <Trash size={14} />,
  file_download: <Download size={14} />,
  email_send: <Mail size={14} />,
  text: <Type size={14} />,
  translate: <Languages size={14} />,
  stock: <TrendingUp size={14} />,
  forex: <ArrowRightLeft size={14} />,
  weather: <Cloud size={14} />,
  air_quality: <Wind size={14} />,
  calendar: <CalendarDays size={14} />,
  mail_fetch: <Inbox size={14} />,
  almanac: <MoonStar size={14} />,
  tw_invoice: <ReceiptText size={14} />,
  app_store: <TabletSmartphone size={14} />,
  price_search: <Tags size={14} />,
  random: <Dices size={14} />,
};

export const CATEGORY_HUE: Record<SkillCategoryKey, string> = {
  extraction: 'cyan',
  browser: 'blue',
  control: 'violet',
  actions: 'green',
  tools: 'gray',
};

export function isDangerSkill(type: SkillType): boolean {
  return DANGER_SKILLS.includes(type);
}

export function skillHue(type: SkillType): string {
  return isDangerSkill(type) ? 'red' : CATEGORY_HUE[SKILL_CATEGORY[type]];
}


