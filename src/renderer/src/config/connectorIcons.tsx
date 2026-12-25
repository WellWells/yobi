import React from 'react';
import {
  BookOpen, Bookmark, Briefcase, Building2, CalendarDays, ChartCandlestick, House, Code, CreditCard, FileSpreadsheet, FileText, FolderGit2, Highlighter, SlidersHorizontal, GraduationCap, Languages, Library, LibraryBig, Mail, MapPin, MessagesSquare, Music, Palette, ReceiptText, Scale, Server, TrainFront, TrendingUp,
} from 'lucide-react';
import {
  AirtableIcon, AsanaIcon, AtlassianIcon, BilibiliIcon, ClickUpIcon, CloudflareIcon, DropboxIcon, FacebookIcon, FigmaIcon, GithubIcon,
  HuggingFaceIcon, InstagramIcon, IntercomIcon, LinearIcon, LineIcon, MiroIcon, NeonIcon, NetflixIcon, NetlifyIcon, NotionIcon, PayPalIcon,
  SentryIcon, SquareIcon, StripeIcon, SupabaseIcon, ThreadsIcon, ThunderbirdIcon, TickTickIcon, TodoistIcon, VercelIcon, WebflowIcon, WixIcon,
  XIcon, YoutubeIcon, ZapierIcon, ZhihuIcon,
} from './brandIcons';
import type { BrandIcon } from './brandIcons';
import { brandTint, readableTint, tileBackground } from './brandTints';
import { findCatalogEntry } from '../../../shared/mcpCatalog';
import type { McpCatalogCategory, McpCatalogEntry } from '../../../shared/mcpCatalog';
import {
  BUILTIN_CALENDAR_SERVER_ID, BUILTIN_MAIL_SERVER_ID, BUILTIN_OFFICE_SERVER_ID, BUILTIN_PAGE_SERVER_ID, BUILTIN_PTT_SERVER_ID, BUILTIN_RAIL_SERVER_ID, BUILTIN_THUNDERBIRD_SERVER_ID,
  BUILTIN_TRANSLATE_SERVER_ID, BUILTIN_TWCOMPANY_SERVER_ID, BUILTIN_TWLAW_SERVER_ID, BUILTIN_TWLIFE_SERVER_ID, BUILTIN_TWSTOCK_SERVER_ID, BUILTIN_X_SERVER_ID, BUILTIN_YAHOO_REALTIME_SERVER_ID, BUILTIN_LYRICS_SERVER_ID, BUILTIN_MAPS_SERVER_ID, BUILTIN_YOBI_SERVER_ID, BUILTIN_YOUTUBE_SERVER_ID, findBuiltinConnectorByUrl,
} from '../../../shared/builtinConnectors';
import { SITE_CONNECTOR_ROWS, siteConnectorServerId } from '../../../shared/siteConnectors';
import type { SiteConnectorSite } from '../../../shared/siteConnectors';
import { BUILTIN_LINE_SERVER_ID } from '../../../shared/types';
import type { Theme } from '../../../shared/themes';

export const BRAND_MARKS: Record<string, BrandIcon> = {
  airtable: AirtableIcon,
  asana: AsanaIcon,
  atlassian: AtlassianIcon,
  clickup: ClickUpIcon,
  cloudflare: CloudflareIcon,
  'cloudflare-docs': CloudflareIcon,
  dropbox: DropboxIcon,
  figma: FigmaIcon,
  github: GithubIcon,
  huggingface: HuggingFaceIcon,
  intercom: IntercomIcon,
  linear: LinearIcon,
  miro: MiroIcon,
  neon: NeonIcon,
  netlify: NetlifyIcon,
  notion: NotionIcon,
  paypal: PayPalIcon,
  sentry: SentryIcon,
  square: SquareIcon,
  stripe: StripeIcon,
  supabase: SupabaseIcon,
  ticktick: TickTickIcon,
  todoist: TodoistIcon,
  vercel: VercelIcon,
  webflow: WebflowIcon,
  wix: WixIcon,
  zapier: ZapierIcon,
};

export const ENTRY_GLYPHS: Record<string, React.FC<{ size?: number }>> = {
  context7: LibraryBig,
  deepwiki: FolderGit2,
  invos: ReceiptText,
  mslearn: GraduationCap,
  raindrop: Bookmark,
  readwise: Highlighter,
};

const CATEGORY_GLYPHS: Record<McpCatalogCategory, React.FC<{ size?: number }>> = {
  docs: BookOpen,
  work: Briefcase,
  design: Palette,
  dev: Code,
  business: CreditCard,
};

export function renderConnectorIcon(entry: McpCatalogEntry | undefined, size = 18): React.ReactNode {
  if (!entry) return <Server size={size} />;
  const Brand = BRAND_MARKS[entry.id];
  if (Brand) return <Brand size={size} />;
  const Glyph = ENTRY_GLYPHS[entry.id] ?? CATEGORY_GLYPHS[entry.category];
  return <Glyph size={size} />;
}

export function connectorTint(entry: McpCatalogEntry | undefined, theme: Theme): string | undefined {
  if (!entry || !BRAND_MARKS[entry.id]) return undefined;
  return brandTint(entry.id, theme);
}

interface BuiltinMark {
  icon: BrandIcon;
  hex: string;
}

export const SITE_CONNECTOR_ICONS: Record<SiteConnectorSite, BrandIcon> = {
  instagram: InstagramIcon,
  facebook: FacebookIcon,
  bilibili: BilibiliIcon,
  threads: ThreadsIcon,
  netflix: NetflixIcon,
  zhihu: ZhihuIcon,
};

export const BUILTIN_MARKS: Record<string, BuiltinMark> = {
  [BUILTIN_LINE_SERVER_ID]: { icon: LineIcon, hex: '#06C755' },
  [BUILTIN_THUNDERBIRD_SERVER_ID]: { icon: ThunderbirdIcon, hex: '#0A84FF' },
  [BUILTIN_X_SERVER_ID]: { icon: XIcon, hex: '#000000' },
  [BUILTIN_RAIL_SERVER_ID]: { icon: TrainFront, hex: '#E3651D' },
  [BUILTIN_PTT_SERVER_ID]: { icon: MessagesSquare, hex: '#2563EB' },
  [BUILTIN_TWLAW_SERVER_ID]: { icon: Scale, hex: '#A16207' },
  [BUILTIN_TWSTOCK_SERVER_ID]: { icon: ChartCandlestick, hex: '#B91C1C' },
  [BUILTIN_TWLIFE_SERVER_ID]: { icon: House, hex: '#0284C7' },
  [BUILTIN_TWCOMPANY_SERVER_ID]: { icon: Building2, hex: '#4338CA' },
  [BUILTIN_YAHOO_REALTIME_SERVER_ID]: { icon: TrendingUp, hex: '#FF0033' },
  [BUILTIN_LYRICS_SERVER_ID]: { icon: Music, hex: '#0F9488' },
  [BUILTIN_MAPS_SERVER_ID]: { icon: MapPin, hex: '#188038' },
  [BUILTIN_YOUTUBE_SERVER_ID]: { icon: YoutubeIcon, hex: '#FF0000' },
  [BUILTIN_MAIL_SERVER_ID]: { icon: Mail, hex: '#D44638' },
  [BUILTIN_CALENDAR_SERVER_ID]: { icon: CalendarDays, hex: '#7C3AED' },
  [BUILTIN_TRANSLATE_SERVER_ID]: { icon: Languages, hex: '#0F8B8D' },
  [BUILTIN_PAGE_SERVER_ID]: { icon: FileText, hex: '#BE185D' },
  [BUILTIN_OFFICE_SERVER_ID]: { icon: FileSpreadsheet, hex: '#1D7A46' },
  [BUILTIN_YOBI_SERVER_ID]: { icon: SlidersHorizontal, hex: '#475569' },
  ...Object.fromEntries(SITE_CONNECTOR_ROWS.map((row) => [
    siteConnectorServerId(row.site), { icon: SITE_CONNECTOR_ICONS[row.site], hex: row.hex },
  ])),
};

function builtinMark(url: string): BuiltinMark | undefined {
  const builtin = findBuiltinConnectorByUrl(url);
  return builtin ? BUILTIN_MARKS[builtin.id] : undefined;
}

export function renderServerIcon(url: string | undefined, size = 18): React.ReactNode {
  const mark = url ? builtinMark(url) : undefined;
  if (mark) {
    const Icon = mark.icon;
    return <Icon size={size} />;
  }
  return renderConnectorIcon(url ? findCatalogEntry(url) : undefined, size);
}

export function renderCandidateIcon(candidate: { url: string; knowledge?: boolean } | undefined, size = 18): React.ReactNode {
  return candidate?.knowledge ? <Library size={size} /> : renderServerIcon(candidate?.url, size);
}

export function serverTint(url: string, theme: Theme): string | undefined {
  const mark = builtinMark(url);
  if (mark) return readableTint(mark.hex, tileBackground(theme));
  return connectorTint(findCatalogEntry(url), theme);
}
