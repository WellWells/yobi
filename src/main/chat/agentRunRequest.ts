import type { BrowserWindow } from 'electron';
import type {
  AgentCommandResult, AgentRunState, BotPlatform, AgentTraceEvent, AgentTurnRecord, PromptPreferences,
  AnswerVideoList, BotPageForward, PlaceCard,
} from '../../shared/types';
import type { AgentToolScope } from '../flow/agent/agentTools';
import type { AgentProgress } from '../flow/agent/agentEngine';
import type { CommandOrigin } from './commandOrigin';
import type { FlowManager } from '../flow';
import type { MemoryNote } from '../../shared/userMemory';
import type { AgentMemoryContext } from './agentMemory';

export type Strings = Record<string, string>;

export interface AgentRunDeps {
  flowManager?: FlowManager;
  getMainWin: () => BrowserWindow | null;
}

export interface AgentRunWatch {
  trace: (event: AgentTraceEvent) => void;
  progress: (progress: AgentProgress, text: string) => void;
}

export interface AgentRunRequest {
  state: AgentRunState;
  resumeFrom?: AgentTurnRecord[];
  strings: Strings;
  deliveredPrompt?: string;
  origin?: CommandOrigin;
  modelNamed?: boolean;
  modelOnly?: boolean;
  onProgressText?: (text: string) => void;
  watch?: AgentRunWatch;
  readAnywhere?: boolean;
  ownConversations?: boolean;
  toolScope?: AgentToolScope;
  memory?: AgentMemoryContext;
  linkQuestions?: boolean;
  allowedMcpServerIds?: readonly string[];
  deniedMcpServerIds?: readonly string[];
  shellInChat?: boolean;
  shellTrustInChat?: boolean;
  connectorChangesInChat?: true | readonly string[];
  flowsInChat?: { owner: boolean; requester: { platform: BotPlatform; userId: string } };
  bot?: BotPlatform;
  spoken?: boolean;
  noQuestions?: boolean;
  asker?: { locale: string; answerInLocale: boolean; prefs: PromptPreferences };
  fileLabel?: string;
  videoListButtons?: boolean;
}

export interface AgentRunOutcome extends AgentCommandResult {
  madeChanges?: true;
  inlineLyrics?: true;
  answer?: string;
  title?: string;
  memoryNotes?: MemoryNote[];
  shellApproval?: boolean;
  files?: string[];
  documents?: string[];
  pageForward?: BotPageForward;
  leadPhotos?: string[];
  placeCard?: PlaceCard;
  pictureUrls?: string[];
  videoList?: AnswerVideoList;
}
