import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import type { OAuthClientInformationFull, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';

export type McpTool = Tool;

export const PICTURES_META_KEY = 'yobi/pictures';

export const DOCUMENTS_META_KEY = 'yobi/documents';
export const DISPLAY_TEXT_META_KEY = 'yobi/displayText';
export const VIDEO_LIST_META_KEY = 'yobi/videoList';

export interface McpCallAccess {
  localFiles?: boolean;
  ownFiles?: readonly string[];
  readAnywhere?: boolean;
}

export interface McpToolResult {
  displayText?: string;
  text: string;
  isError: boolean;
  pictures?: string[];
  documents?: string[];
  videoList?: string;
}

export interface McpAuthRecord {
  client?: OAuthClientInformationFull;
  tokens?: OAuthTokens;
  manualToken?: string;
}
