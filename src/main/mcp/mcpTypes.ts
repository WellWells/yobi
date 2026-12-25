import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import type { TurnWidget } from '../../shared/widgets/turnWidgets';
import type { OAuthClientInformationFull, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';

export type McpTool = Tool;

export const PICTURES_META_KEY = 'yobi/pictures';

export const DOCUMENTS_META_KEY = 'yobi/documents';
export const DISPLAY_TEXT_META_KEY = 'yobi/displayText';
export const VIDEO_LIST_META_KEY = 'yobi/videoList';
export const WIDGETS_META_KEY = 'yobi/widgets';
export const ANSWER_LOST_META_KEY = 'yobi/answerLost';

export interface McpCallAccess {
  localFiles?: boolean;
  ownFiles?: readonly string[];
  readAnywhere?: boolean;
  ownConversations?: { current?: string };
}

export interface McpToolResult {
  displayText?: string;
  text: string;
  isError: boolean;
  answerLost?: true;
  pictures?: string[];
  documents?: string[];
  videoList?: string;
  widgets?: TurnWidget[];
}

export interface McpAuthRecord {
  client?: OAuthClientInformationFull;
  tokens?: OAuthTokens;
  manualToken?: string;
}
