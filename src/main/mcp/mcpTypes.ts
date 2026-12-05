import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import type { OAuthClientInformationFull, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';

export type McpTool = Tool;

export const PICTURES_META_KEY = 'yobi/pictures';

export const DOCUMENTS_META_KEY = 'yobi/documents';
export const DISPLAY_TEXT_META_KEY = 'yobi/displayText';

export interface McpCallAccess {
  localFiles?: boolean;
  ownFiles?: readonly string[];
}

export interface McpToolResult {
  displayText?: string;
  text: string;
  isError: boolean;
  pictures?: string[];
  documents?: string[];
}

export interface McpAuthRecord {
  client?: OAuthClientInformationFull;
  tokens?: OAuthTokens;
  manualToken?: string;
}
