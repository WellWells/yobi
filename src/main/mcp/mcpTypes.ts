import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import type { OAuthClientInformationFull, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';

export type McpTool = Tool;

/**
 * Where an in-process tool lists the pictures it saved for the answer (absolute paths in the chat
 * media folder). Read only from built-in connectors: a remote server's `_meta` names no local file.
 */
export const PICTURES_META_KEY = 'yobi/pictures';

/**
 * Where a built-in connector lists the files a call wrote that the user should get with the answer
 * (an edited spreadsheet), absolute paths in the workspace folder (Downloads/Yobi). Read only from built-in connectors.
 */
export const DOCUMENTS_META_KEY = 'yobi/documents';
export const DISPLAY_TEXT_META_KEY = 'yobi/displayText';

/**
 * What the run behind a connector call may read on this computer. `localFiles: false` (a bot run
 * without the local grant): a path a connector reads must be one of `ownFiles`, the absolute paths
 * of the request's attachments and the files the run made. Absent = the /agent read sandbox only.
 */
export interface McpCallAccess {
  localFiles?: boolean;
  ownFiles?: readonly string[];
}

export interface McpToolResult {
  /** User-only text from the built-in lyrics connector. Never passed to a model. */
  displayText?: string;
  text: string;
  isError: boolean;
  /** Pictures a built-in connector saved for the answer (the metro map), absolute paths; never from a remote server. */
  pictures?: string[];
  /** Files a built-in connector's call wrote for the answer, absolute paths; never from a remote server. */
  documents?: string[];
}

export interface McpAuthRecord {
  client?: OAuthClientInformationFull;
  tokens?: OAuthTokens;
  manualToken?: string;
}
