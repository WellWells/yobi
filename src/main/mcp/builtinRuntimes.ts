import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { McpCallAccess } from './mcpTypes';
import { BUILTIN_CALENDAR_SERVER_ID, BUILTIN_MAIL_SERVER_ID, BUILTIN_OFFICE_SERVER_ID, BUILTIN_PAGE_SERVER_ID, BUILTIN_PTT_SERVER_ID, BUILTIN_RAIL_SERVER_ID, BUILTIN_THUNDERBIRD_SERVER_ID, BUILTIN_TRANSLATE_SERVER_ID, BUILTIN_TWCOMPANY_SERVER_ID, BUILTIN_TWLAW_SERVER_ID, BUILTIN_TWLIFE_SERVER_ID, BUILTIN_TWSTOCK_SERVER_ID, BUILTIN_X_SERVER_ID, BUILTIN_YAHOO_REALTIME_SERVER_ID, BUILTIN_LYRICS_SERVER_ID, BUILTIN_MAPS_SERVER_ID, BUILTIN_YOUTUBE_SERVER_ID, BUILTIN_YOBI_SERVER_ID, THUNDERBIRD_UNAVAILABLE_ERROR, OFFICE_TOOL_MISSING_ERROR } from '../../shared/builtinConnectors';
import { BUILTIN_LINE_SERVER_ID } from '../../shared/types';
import { forgetStoredLineKey } from '../line/lineKeyStore';
import { connectionFileFingerprint } from '../thunderbird/bridge';
import { bySiteConnectorId } from '../siteConnector';
import { OFFICE_CALL_TIMEOUT_MS, officeAvailability } from '../office/officeAvailability';
import { SAVE_BESIDE_SOURCE_ARG, TRANSLATE_CALL_TIMEOUT_MS } from '../translate/translateLimits';

export interface BuiltinConnection {
  client: Client;
  close: () => Promise<void>;
}

export interface BuiltinRuntime {
  connect: (clientName: string, clientVersion: string) => Promise<BuiltinConnection>;
  onDisabled?: () => void;
  prepareCall?: (toolName: string, args: Record<string, unknown>, access: McpCallAccess) => Promise<{ args: Record<string, unknown> } | { denied: string }>;
  finishCall?: (toolName: string, result: CallToolResult) => Promise<CallToolResult>;
  availability?: () => string | null;
  unavailableError?: string;
  callTimeoutMs?: number;
}

async function prepareSubtitleCall(args: Record<string, unknown>, access: McpCallAccess = {}): Promise<{ args: Record<string, unknown> } | { denied: string }> {
  const { [SAVE_BESIDE_SOURCE_ARG]: _fromModel, ...clean } = args;
  const verdict = await (await import('./agentAttachmentGuard')).prepareReadPathCall(clean, 'path', access);
  if ('denied' in verdict || access.readAnywhere !== true) return verdict;
  return { args: { ...verdict.args, [SAVE_BESIDE_SOURCE_ARG]: true } };
}

const INDEX_CALL_TIMEOUT_MS = 6 * 60_000;

const TW_DATA_CALL_TIMEOUT_MS = 3 * 60_000;

const LINE_FILE_TOOLS: ReadonlySet<string> = new Set(['line_send', 'line_add_album_photos']);
const LINE_IMAGE_TOOLS: ReadonlySet<string> = new Set(['line_add_poll', 'line_change_poll']);

export const BUILTIN_RUNTIMES: Readonly<Record<string, BuiltinRuntime>> = {
  [BUILTIN_LINE_SERVER_ID]: {
    connect: async (name, version) => (await import('../line/lineConnection')).connectLineMcp(name, version),
    prepareCall: async (toolName, args, access) => {
      if (LINE_FILE_TOOLS.has(toolName)) return (await import('./agentAttachmentGuard')).prepareLineSendCall(args, access);
      if (LINE_IMAGE_TOOLS.has(toolName)) return (await import('./agentAttachmentGuard')).preparePollImagesCall(args, access);
      return { args };
    },
    onDisabled: forgetStoredLineKey,
  },
  [BUILTIN_THUNDERBIRD_SERVER_ID]: {
    connect: async (name, version) =>
      (await import('../thunderbird/thunderbirdConnection')).connectThunderbirdMcp(name, version),
    prepareCall: async (_toolName, args, access) =>
      (await import('../thunderbird/thunderbirdConnection')).prepareThunderbirdCall(args, access),
    finishCall: async (toolName, result) =>
      (await import('../thunderbird/thunderbirdConnection')).finishThunderbirdResult(toolName, result),
    availability: () => connectionFileFingerprint(),
    unavailableError: THUNDERBIRD_UNAVAILABLE_ERROR,
  },
  [BUILTIN_X_SERVER_ID]: {
    connect: async (name, version) => (await import('../x/xConnection')).connectXMcp(name, version),
  },
  [BUILTIN_RAIL_SERVER_ID]: {
    connect: async (name, version) => (await import('../rail/railConnection')).connectRailMcp(name, version),
  },
  [BUILTIN_PTT_SERVER_ID]: {
    connect: async (name, version) => (await import('../ptt/pttConnection')).connectPttMcp(name, version),
  },
  [BUILTIN_TWLAW_SERVER_ID]: {
    connect: async (name, version) => (await import('../twLaw/lawConnection')).connectLawMcp(name, version),
    callTimeoutMs: INDEX_CALL_TIMEOUT_MS,
  },
  [BUILTIN_TWSTOCK_SERVER_ID]: {
    connect: async (name, version) => (await import('../twStock/stockConnection')).connectStockMcp(name, version),
    callTimeoutMs: TW_DATA_CALL_TIMEOUT_MS,
  },
  [BUILTIN_TWLIFE_SERVER_ID]: {
    connect: async (name, version) => (await import('../twLife/lifeConnection')).connectLifeMcp(name, version),
    callTimeoutMs: TW_DATA_CALL_TIMEOUT_MS,
  },
  [BUILTIN_TWCOMPANY_SERVER_ID]: {
    connect: async (name, version) => (await import('../twCompany/companyConnection')).connectCompanyMcp(name, version),
    callTimeoutMs: INDEX_CALL_TIMEOUT_MS,
  },
  [BUILTIN_YAHOO_REALTIME_SERVER_ID]: {
    connect: async (name, version) => (await import('../yahooRealtime/yahooRealtimeConnection')).connectYahooRealtimeMcp(name, version),
  },
  [BUILTIN_LYRICS_SERVER_ID]: {
    callTimeoutMs: 240_000,
    connect: async (name, version) => (await import('../lyrics/lyricsConnection')).connectLyricsMcp(name, version),
  },
  [BUILTIN_MAPS_SERVER_ID]: {
    connect: async (name, version) => (await import('../maps/mapsConnection')).connectMapsMcp(name, version),
  },
  [BUILTIN_YOUTUBE_SERVER_ID]: {
    connect: async (name, version) => (await import('../youtube/youtubeConnection')).connectYoutubeMcp(name, version),
  },
  [BUILTIN_MAIL_SERVER_ID]: {
    connect: async (name, version) => (await import('../mail/mailConnection')).connectMailMcp(name, version),
    prepareCall: async (_toolName, args, access) => (await import('../mail/mailConnection')).prepareMailCall(args, access),
    onDisabled: () => {
      void import('../mail/mailConnection').then((mail) => mail.closeMailConnection());
    },
  },
  [BUILTIN_CALENDAR_SERVER_ID]: {
    connect: async (name, version) => (await import('../calendar/calendarConnection')).connectCalendarMcp(name, version),
  },
  [BUILTIN_TRANSLATE_SERVER_ID]: {
    connect: async (name, version) => (await import('../translate/translateConnection')).connectTranslateMcp(name, version),
    prepareCall: async (toolName, args, access) => (toolName === 'translate_subtitle' ? prepareSubtitleCall(args, access) : { args }),
    callTimeoutMs: TRANSLATE_CALL_TIMEOUT_MS,
  },
  [BUILTIN_PAGE_SERVER_ID]: {
    connect: async (name, version) => (await import('../pageRead/pageReadConnection')).connectPageReadMcp(name, version),
  },
  [BUILTIN_OFFICE_SERVER_ID]: {
    connect: async (name, version) => (await import('../office/officeConnection')).connectOfficeMcp(name, version),
    prepareCall: async (_toolName, args, access) => (await import('../office/officeConnection')).prepareOfficeCall(args, access),
    availability: officeAvailability,
    unavailableError: OFFICE_TOOL_MISSING_ERROR,
    callTimeoutMs: OFFICE_CALL_TIMEOUT_MS,
  },
  [BUILTIN_YOBI_SERVER_ID]: {
    connect: async (name, version) => (await import('../yobiControl/yobiConnection')).connectYobiMcp(name, version),
    prepareCall: async (toolName, args, access) => {
      if (toolName === 'yobi_search_conversations') return (await import('../yobiControl/yobiConversationSearch')).prepareConversationSearch(args, access);
      if (toolName === 'yobi_list_conversations') return (await import('../yobiControl/yobiConversationList')).prepareConversationList(args, access);
      return { args };
    },
  },
  ...bySiteConnectorId(({ connect }): BuiltinRuntime => ({ connect })),
};
