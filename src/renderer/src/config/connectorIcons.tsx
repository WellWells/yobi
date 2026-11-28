import React from 'react';
import {
  BookOpen, Briefcase, CalendarDays, Code, CreditCard, FileSpreadsheet, FileText, FolderGit2, SlidersHorizontal, GraduationCap, Languages, Library, LibraryBig, Mail, MessagesSquare, Music, Palette, Scale, Server, TrainFront, TrendingUp,
} from 'lucide-react';
import {
  AirtableIcon, AsanaIcon, AtlassianIcon, BilibiliIcon, CloudflareIcon, DropboxIcon, FacebookIcon, FigmaIcon, GithubIcon,
  HuggingFaceIcon, InstagramIcon, IntercomIcon, LinearIcon, LineIcon, NeonIcon, NetflixIcon, NetlifyIcon, NotionIcon, PayPalIcon,
  SentryIcon, SquareIcon, StripeIcon, SupabaseIcon, ThreadsIcon, ThunderbirdIcon, VercelIcon, WebflowIcon, WixIcon,
  XIcon, ZapierIcon, ZhihuIcon,
} from './brandIcons';
import type { BrandIcon } from './brandIcons';
import { brandTint, readableTint, tileBackground } from './brandTints';
import { findCatalogEntry } from '../../../shared/mcpCatalog';
import type { McpCatalogCategory, McpCatalogEntry } from '../../../shared/mcpCatalog';
import {
  BUILTIN_CALENDAR_SERVER_ID, BUILTIN_MAIL_SERVER_ID, BUILTIN_OFFICE_SERVER_ID, BUILTIN_PAGE_SERVER_ID, BUILTIN_PTT_SERVER_ID, BUILTIN_RAIL_SERVER_ID, BUILTIN_THUNDERBIRD_SERVER_ID,
  BUILTIN_TRANSLATE_SERVER_ID, BUILTIN_TWLAW_SERVER_ID, BUILTIN_X_SERVER_ID, BUILTIN_YAHOO_REALTIME_SERVER_ID, BUILTIN_LYRICS_SERVER_ID, BUILTIN_YOBI_SERVER_ID, findBuiltinConnectorByUrl,
} from '../../../shared/builtinConnectors';
import { SITE_CONNECTOR_ROWS, siteConnectorServerId } from '../../../shared/siteConnectors';
import type { SiteConnectorSite } from '../../../shared/siteConnectors';
import { BUILTIN_LINE_SERVER_ID } from '../../../shared/types';
import type { Theme } from '../../../shared/themes';

export const BRAND_MARKS: Record<string, BrandIcon> = {
  airtable: AirtableIcon,
  asana: AsanaIcon,
  atlassian: AtlassianIcon,
  cloudflare: CloudflareIcon,
  'cloudflare-docs': CloudflareIcon,
  dropbox: DropboxIcon,
  figma: FigmaIcon,
  github: GithubIcon,
  huggingface: HuggingFaceIcon,
  intercom: IntercomIcon,
  linear: LinearIcon,
  neon: NeonIcon,
  netlify: NetlifyIcon,
  notion: NotionIcon,
  paypal: PayPalIcon,
  sentry: SentryIcon,
  square: SquareIcon,
  stripe: StripeIcon,
  supabase: SupabaseIcon,
  vercel: VercelIcon,
  webflow: WebflowIcon,
  wix: WixIcon,
  zapier: ZapierIcon,
};

/**
 * Catalog entries with no brand mark of their own. Without these the three docs services all
 * fell back to the same docs book and could not be told apart in the gallery.
 */
export const ENTRY_GLYPHS: Record<string, React.FC<{ size?: number }>> = {
  context7: LibraryBig,
  deepwiki: FolderGit2,
  mslearn: GraduationCap,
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

/** Each sign-in site connector's mark; its brand colour is in its row (`shared/siteConnectors.ts`). */
export const SITE_CONNECTOR_ICONS: Record<SiteConnectorSite, BrandIcon> = {
  instagram: InstagramIcon,
  facebook: FacebookIcon,
  bilibili: BilibiliIcon,
  // Black like X's: it takes the text colour on every theme.
  threads: ThreadsIcon,
  netflix: NetflixIcon,
  zhihu: ZhihuIcon,
};

/** The built-in connectors have no catalog entry, so their marks live here. */
export const BUILTIN_MARKS: Record<string, BuiltinMark> = {
  // LINE's green since its 2020 rebrand; simple-icons still ships the older #00C300.
  [BUILTIN_LINE_SERVER_ID]: { icon: LineIcon, hex: '#06C755' },
  [BUILTIN_THUNDERBIRD_SERVER_ID]: { icon: ThunderbirdIcon, hex: '#0A84FF' },
  [BUILTIN_X_SERVER_ID]: { icon: XIcon, hex: '#000000' },
  // Two railways, no one brand: a plain train in THSR's orange.
  [BUILTIN_RAIL_SERVER_ID]: { icon: TrainFront, hex: '#E3651D' },
  // PTT has no mark of its own anyone would know: a forum's speech bubbles in a terminal blue.
  [BUILTIN_PTT_SERVER_ID]: { icon: MessagesSquare, hex: '#2563EB' },
  // The ministry's database has no mark of its own: the scales of justice in a bronze no other built-in uses.
  [BUILTIN_TWLAW_SERVER_ID]: { icon: Scale, hex: '#A16207' },
  // Not Yahoo's own product mark: a trend line in Yahoo! JAPAN's red.
  [BUILTIN_YAHOO_REALTIME_SERVER_ID]: { icon: TrendingUp, hex: '#FF0033' },
  // Not LRCLIB's mark (it has none to speak of): a note in a teal no other built-in uses.
  [BUILTIN_LYRICS_SERVER_ID]: { icon: Music, hex: '#0F9488' },
  // Any IMAP mailbox, not only Gmail: a plain envelope in a mail red.
  [BUILTIN_MAIL_SERVER_ID]: { icon: Mail, hex: '#D44638' },
  // Any CalDAV server or .ics feed, not one brand: a plain calendar in a violet no other built-in uses.
  [BUILTIN_CALENDAR_SERVER_ID]: { icon: CalendarDays, hex: '#7C3AED' },
  // Not Microsoft's own product: the language mark in a teal no other built-in uses.
  [BUILTIN_TRANSLATE_SERVER_ID]: { icon: Languages, hex: '#0F8B8D' },
  // Many outlets, no one brand: a plain newspaper in a rose no other built-in uses.
  [BUILTIN_PAGE_SERVER_ID]: { icon: FileText, hex: '#BE185D' },
  // Word, Excel and PowerPoint files, not Microsoft's product: a spreadsheet in a green no other built-in uses.
  [BUILTIN_OFFICE_SERVER_ID]: { icon: FileSpreadsheet, hex: '#1D7A46' },
  // Yobi's own settings: the settings sliders in a slate no other built-in uses.
  [BUILTIN_YOBI_SERVER_ID]: { icon: SlidersHorizontal, hex: '#475569' },
  ...Object.fromEntries(SITE_CONNECTOR_ROWS.map((row) => [
    siteConnectorServerId(row.site), { icon: SITE_CONNECTOR_ICONS[row.site], hex: row.hex },
  ])),
};

function builtinMark(url: string): BuiltinMark | undefined {
  const builtin = findBuiltinConnectorByUrl(url);
  return builtin ? BUILTIN_MARKS[builtin.id] : undefined;
}

/** A connector's icon wherever it is shown, by its URL: a built-in's mark, the catalog brand, or the category glyph. */
export function renderServerIcon(url: string | undefined, size = 18): React.ReactNode {
  const mark = url ? builtinMark(url) : undefined;
  if (mark) {
    const Icon = mark.icon;
    return <Icon size={size} />;
  }
  return renderConnectorIcon(url ? findCatalogEntry(url) : undefined, size);
}

/** A composer candidate's icon: a knowledge base's own glyph, else the connector's. */
export function renderCandidateIcon(candidate: { url: string; knowledge?: boolean } | undefined, size = 18): React.ReactNode {
  return candidate?.knowledge ? <Library size={size} /> : renderServerIcon(candidate?.url, size);
}

/** The brand colour for that icon on this theme's tiles; undefined means inherit the text colour. */
export function serverTint(url: string, theme: Theme): string | undefined {
  const mark = builtinMark(url);
  if (mark) return readableTint(mark.hex, tileBackground(theme));
  return connectorTint(findCatalogEntry(url), theme);
}
