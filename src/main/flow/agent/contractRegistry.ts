import type { McpTool } from '../../mcp/mcpTypes';
import {
  BUILTIN_CALENDAR_SERVER_ID, BUILTIN_MAIL_SERVER_ID, BUILTIN_OFFICE_SERVER_ID, BUILTIN_PTT_SERVER_ID, BUILTIN_RAIL_SERVER_ID, BUILTIN_THUNDERBIRD_SERVER_ID, BUILTIN_X_SERVER_ID,
  BUILTIN_TWCOMPANY_SERVER_ID, BUILTIN_TWLAW_SERVER_ID, BUILTIN_TWLIFE_SERVER_ID, BUILTIN_TWSTOCK_SERVER_ID,
  BUILTIN_YAHOO_REALTIME_SERVER_ID, BUILTIN_LYRICS_SERVER_ID, BUILTIN_MAPS_SERVER_ID, BUILTIN_YOBI_SERVER_ID, BUILTIN_YOUTUBE_SERVER_ID,
} from '../../../shared/builtinConnectors';
import { YAHOO_REALTIME_NOTES } from './connectors/yahooRealtimeContract';
import { LYRICS_NOTES } from './connectors/lyricsContract';
import { MAPS_NOTES } from './connectors/mapsContract';
import { YOUTUBE_NOTES } from './connectors/youtubeContract';
import { TW_COMPANY_NOTES, TW_LIFE_NOTES, TW_STOCK_NOTES } from './connectors/twDataContract';
import { TW_LAW_NOTES } from './connectors/twLawContract';
import { YOBI_CONTRACTS } from './connectors/yobiContract';
import { BUILTIN_LINE_SERVER_ID } from '../../../shared/types';
import { MAIL_CONTRACTS, MAIL_NOTES } from './connectors/mailContract';
import { CALENDAR_CONTRACTS, CALENDAR_NOTES } from './connectors/calendarContract';
import { genericContract } from './toolContracts';
import type { LedgerView, ToolContract } from './toolContracts';
import { THUNDERBIRD_CONTRACTS, THUNDERBIRD_NOTES } from './connectors/thunderbirdContract';
import { X_NOTES } from './connectors/xContract';
import { RAIL_CONTRACTS, RAIL_NOTES } from './connectors/railContract';
import { PTT_NOTES } from './connectors/pttContract';
import { NOTION_CONTRACTS, NOTION_NOTES } from './connectors/notionContract';
import { LINE_CONTRACTS, LINE_NOTES } from './connectors/lineContract';
import { OFFICE_CONTRACTS, OFFICE_NOTES } from './connectors/officeContract';
import { renderIdentityContext } from './connectors/thunderbirdFacts';
import { bySiteConnectorId } from '../../siteConnector';

interface ConnectorContracts {
  tools: Readonly<Record<string, ToolContract>>;
  notes: string;
}

const CONNECTORS: Readonly<Record<string, ConnectorContracts>> = {
  [BUILTIN_THUNDERBIRD_SERVER_ID]: { tools: THUNDERBIRD_CONTRACTS, notes: THUNDERBIRD_NOTES },
  [BUILTIN_X_SERVER_ID]: { tools: {}, notes: X_NOTES },
  [BUILTIN_RAIL_SERVER_ID]: { tools: RAIL_CONTRACTS, notes: RAIL_NOTES },
  [BUILTIN_PTT_SERVER_ID]: { tools: {}, notes: PTT_NOTES },
  [BUILTIN_TWLAW_SERVER_ID]: { tools: {}, notes: TW_LAW_NOTES },
  [BUILTIN_TWSTOCK_SERVER_ID]: { tools: {}, notes: TW_STOCK_NOTES },
  [BUILTIN_TWLIFE_SERVER_ID]: { tools: {}, notes: TW_LIFE_NOTES },
  [BUILTIN_TWCOMPANY_SERVER_ID]: { tools: {}, notes: TW_COMPANY_NOTES },
  [BUILTIN_YAHOO_REALTIME_SERVER_ID]: { tools: {}, notes: YAHOO_REALTIME_NOTES },
  [BUILTIN_LYRICS_SERVER_ID]: { tools: {}, notes: LYRICS_NOTES },
  [BUILTIN_MAPS_SERVER_ID]: { tools: {}, notes: MAPS_NOTES },
  [BUILTIN_YOUTUBE_SERVER_ID]: { tools: {}, notes: YOUTUBE_NOTES },
  [BUILTIN_MAIL_SERVER_ID]: { tools: MAIL_CONTRACTS, notes: MAIL_NOTES },
  [BUILTIN_CALENDAR_SERVER_ID]: { tools: CALENDAR_CONTRACTS, notes: CALENDAR_NOTES },
  [BUILTIN_LINE_SERVER_ID]: { tools: LINE_CONTRACTS, notes: LINE_NOTES },
  [BUILTIN_OFFICE_SERVER_ID]: { tools: OFFICE_CONTRACTS, notes: OFFICE_NOTES },
  [BUILTIN_YOBI_SERVER_ID]: { tools: YOBI_CONTRACTS, notes: '' },
  ...bySiteConnectorId(({ notes }): ConnectorContracts => ({ tools: {}, notes })),
};

const KNOWN_TOOLSETS: readonly ConnectorContracts[] = [
  { tools: NOTION_CONTRACTS, notes: NOTION_NOTES },
];

function toolsetContract(name: string): ToolContract | undefined {
  for (const toolset of KNOWN_TOOLSETS) {
    if (Object.hasOwn(toolset.tools, name)) return toolset.tools[name];
  }
  return undefined;
}

export function resolveToolContract(serverId: string, tool: McpTool): ToolContract {
  return CONNECTORS[serverId]?.tools[tool.name] ?? toolsetContract(tool.name) ?? genericContract(tool);
}

export function toolTitleKey(serverId: string, toolName: string): string | undefined {
  return CONNECTORS[serverId]?.tools[toolName]?.titleKey;
}

export interface NotedServer {
  serverId: string;
  tools: readonly McpTool[];
}

export function connectorNotes(servers: readonly NotedServer[]): string[] {
  const notes = servers.map((server) => CONNECTORS[server.serverId]?.notes
    ?? KNOWN_TOOLSETS.find((toolset) => server.tools.some((tool) => Object.hasOwn(toolset.tools, tool.name)))?.notes
    ?? '');
  return [...new Set(notes)].filter(Boolean);
}

export function renderRuntimeContext(ledger: LedgerView, maxChars: number): string {
  const text = renderIdentityContext(ledger);
  return text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text;
}
