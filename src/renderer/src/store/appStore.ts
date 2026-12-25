import { create } from 'zustand';
import { AUTH_PROVIDERS, isByokTargetUrl } from '../../../shared/types';
import type { AccountStatus, AuthProvider, HiddenSources, OutputFile, Provider, QueueState, ReadingZoomCommand } from '../../../shared/types';
import type { GeminiModelState } from '../../../shared/geminiModels';
import type { ClaudeModelState } from '../../../shared/claudeModels';
import type { ChatgptModelState } from '../../../shared/chatgptModels';
import type { PerplexityModelState } from '../../../shared/perplexityModels';
import type { StepProgress } from '../../../shared/stepProgress';
import { parseMarkdownBlocks, conversationAliases } from '../utils/parseMarkdownBlocks';
import type { MarkdownBlocks } from '../utils/parseMarkdownBlocks';
import { parseConversationDoc } from '../../../shared/conversationDoc';
import { isWebClient } from '../utils/webClient';
import { rememberLastActivity } from '../utils/lastActivity';
import { keepUnchangedFiles, sameKeys, sameOutputFile } from './outputFileIdentity';
import { closeSidebarDrawer } from './sidebarDrawerStore';
import { dropQuestionOfTempChat } from './useAgentRunStore';
import { notionConversation } from '../../../shared/notion/notionDoc';
import type { ConversationDoc } from '../../../shared/conversationDoc';
import { DEFAULT_MODEL_URL } from '../config/models';
import type { ModelOption } from '../config/models';
import type { LogLevel } from '../components/logFormat';

export interface LogFilterRequest {
  levels: LogLevel[];
  scope?: string;
}

export function selectHiddenSources(s: {
  hiddenProviders: Provider[];
  hiddenByokIds: string[];
  hiddenByokGroupIds: string[];
}): HiddenSources {
  return {
    providers: s.hiddenProviders,
    byokIds: s.hiddenByokIds,
    byokGroupIds: s.hiddenByokGroupIds,
  };
}

export function selectSavedKeys(s: { byokModels: ModelOption[]; byokGroupModels: ModelOption[] }): string {
  return [...s.byokModels, ...s.byokGroupModels].map((model) => `${model.url}=${model.label}`).join('|');
}

export function isModelGone(s: { byokModelsLoaded: boolean; byokModels: ModelOption[]; byokGroupModels: ModelOption[] }, url: string): boolean {
  return s.byokModelsLoaded && isByokTargetUrl(url) && ![...s.byokModels, ...s.byokGroupModels].some((model) => model.url === url);
}

export const NEW_CONVERSATION_KEY = '';
export const OVER_TEMP_CHAT_KEY = 'temporary:over';

export interface PendingTurn {
  sendId: string;
  prompt: string;
  typed?: string;
  runId?: string;
  beganAt?: number;
  attachments?: string[];
  attachmentFiles?: string[];
  command?: boolean;
  progress?: StepProgress;
  doing?: string;
  shell?: PendingShell;
}

export interface ReturnedSend {
  text: string;
  files: string[];
  temporary?: number;
}

function returnedToListed(returned: Record<string, ReturnedSend[]>, listed: ReadonlySet<string>): Record<string, ReturnedSend[]> {
  const gone = Object.keys(returned).filter((path) => path !== NEW_CONVERSATION_KEY && !listed.has(path));
  if (gone.length === 0) return returned;
  const kept = Object.fromEntries(Object.entries(returned).filter(([path]) => !gone.includes(path)));
  return { ...kept, [NEW_CONVERSATION_KEY]: [...(returned[NEW_CONVERSATION_KEY] ?? []), ...gone.flatMap((path) => returned[path])] };
}

function switchTempChat(state: AppState, tempChatMode: boolean): Partial<AppState> {
  if (tempChatMode === state.tempChatMode) return {};
  dropQuestionOfTempChat();
  const { [NEW_CONVERSATION_KEY]: unsaved = [], ...pendingTurns } = state.pendingTurns;
  return {
    tempChatMode,
    tempChatId: state.tempChatId + 1,
    pageId: state.pageId + 1,
    tempChatContent: null,
    tempChatBlocks: null,
    tempChatConversation: null,
    ...(unsaved.length > 0
      ? { pendingTurns: { ...pendingTurns, [OVER_TEMP_CHAT_KEY]: [...(pendingTurns[OVER_TEMP_CHAT_KEY] ?? []), ...unsaved] } }
      : {}),
  };
}

export interface PendingShell {
  command: string;
  output: string;
  running: boolean;
  shellLabel?: string;
  folder?: string;
  exitCode?: number | null;
  stopped?: boolean;
}

export type View = 'chat' | 'settings' | 'about' | 'logs' | 'flow';

export const NAV_ORDER: View[] = ['chat', 'flow', 'logs', 'settings', 'about'];

export type MainView = 'chat' | 'flow';

export function isMainView(view: View): view is MainView {
  return view === 'chat' || view === 'flow';
}

export function drawnView(state: { currentView: View; lastMainView: MainView }): MainView {
  return isMainView(state.currentView) ? state.currentView : state.lastMainView;
}

export type LayoutMode = 'stacked' | 'side-by-side';

export const LOG_BUFFER_CAP = 5_000;
const LOG_BUFFER_TRIM = Math.floor(LOG_BUFFER_CAP * 0.1);

type FileUpdateOptions = { markUnread?: boolean };
const MD_ZOOM_STEP = 10;
const MD_ZOOM_MIN = 70;
const MD_ZOOM_MAX = 200;

function normalizeMarkdownZoom(value: number): number {
  if (!Number.isFinite(value)) return 100;
  const rounded = Math.round(value / MD_ZOOM_STEP) * MD_ZOOM_STEP;
  return Math.min(MD_ZOOM_MAX, Math.max(MD_ZOOM_MIN, rounded));
}

function createMarkdownZoomUpdate(nextZoom: number): { markdownZoom: number } {
  const markdownZoom = normalizeMarkdownZoom(nextZoom);
  window.electronAPI.updateMarkdownZoom(markdownZoom).catch(() => {});
  return { markdownZoom };
}

export type AccountStatusMap = Record<AuthProvider, boolean | null>;

function initAccountStatuses(): AccountStatusMap {
  return AUTH_PROVIDERS.reduce((acc, provider) => {
    acc[provider] = null;
    return acc;
  }, {} as AccountStatusMap);
}

interface AppState {
  status: 'idle' | 'processing';
  queue: QueueState;
  accountStatuses: AccountStatusMap;
  logs: string[];

  files: OutputFile[];
  selectedFile: OutputFile | null;
  fileContent: string | null;
  contentFailed: boolean;
  parsedBlocks: MarkdownBlocks | null;
  conversation: ConversationDoc | null;
  selectedJustMade: boolean;
  pageId: number;
  pendingTurns: Record<string, PendingTurn[]>;
  returnedSends: Record<string, ReturnedSend[]>;
  unreadFilePaths: Record<string, true>;

  tempChatMode: boolean;
  tempChatId: number;
  tempChatContent: string | null;
  tempChatBlocks: MarkdownBlocks | null;
  tempChatConversation: ConversationDoc | null;

  currentView: View;
  lastMainView: MainView;
  logLevelRequest: LogFilterRequest | null;
  settingsCategoryRequest: string | null;
  knowledgeChatRequest: string | null;
  openKnowledgeId: string | null;
  knowledgeAskRequest: { kbId: string; files: string[] } | null;

  layoutMode: LayoutMode;
  markdownZoom: number;
  imageToolsEnabled: boolean;
  showTokenUsage: boolean;
  showRecap: boolean;

  hotkey: string;
  regionHotkey: string;
  userNickname: string;
  aiUrl: string;
  aiUrlLoaded: boolean;
  aiUrlOwn: boolean;
  savedAiUrl: string;
  byokModels: ModelOption[];
  byokGroupModels: ModelOption[];
  byokModelsLoaded: boolean;
  geminiModels: GeminiModelState | null;
  claudeModels: ClaudeModelState | null;
  chatgptModels: ChatgptModelState | null;
  perplexityModels: PerplexityModelState | null;
  hiddenProviders: Provider[];
  hiddenByokIds: string[];
  hiddenByokGroupIds: string[];
  hiddenSourcesLoaded: boolean;

  setStatus: (status: 'idle' | 'processing') => void;
  setQueue: (q: QueueState) => void;
  setAccountStatuses: (list: AccountStatus[]) => void;
  setAccountStatus: (status: AccountStatus) => void;
  appendLog: (msg: string) => void;
  clearLogs: () => void;
  setFiles: (files: OutputFile[], options?: FileUpdateOptions) => void;
  selectFile: (file: OutputFile | null, justMade?: boolean) => void;
  markFileUnread: (filePath: string) => void;
  setFileContent: (content: string | null) => void;
  failFileContent: () => void;
  addPendingTurn: (conversationPath: string, turn: PendingTurn) => void;
  clearPendingTurn: (sendId: string) => void;
  giveBack: (path: string, returned: ReturnedSend) => void;
  giveBackSend: (sendId: string) => void;
  takeReturnedSends: (path: string) => ReturnedSend[];
  setPendingTurnProgress: (sendId: string, progress: StepProgress) => void;
  updatePendingShell: (sendId: string, patch: Partial<PendingShell>) => void;
  setTempChatMode: (enabled: boolean) => void;
  leaveTempChat: () => void;
  setTempChatResult: (content: string, again?: boolean) => void;
  readHeadingsAgain: () => void;
  setView: (view: View) => void;
  closeSettings: () => void;
  startKnowledgeChat: (kbId: string) => void;
  openKnowledge: (kbId: string | null) => void;
  clearKnowledgeChatRequest: () => void;
  askKnowledgeFiles: (kbId: string, files: string[]) => void;
  clearKnowledgeAskRequest: () => void;
  openLogsFiltered: (levels: LogLevel[], scope?: string) => void;
  clearLogLevelRequest: () => void;
  openSettingsCategory: (category: string) => void;
  clearSettingsCategoryRequest: () => void;
  setLayoutMode: (mode: LayoutMode) => void;
  zoomInMarkdown: () => void;
  zoomOutMarkdown: () => void;
  resetMarkdownZoom: () => void;
  applyReadingZoomCommand: (command: ReadingZoomCommand) => void;
  setShowTokenUsage: (show: boolean) => void;
  setShowRecap: (show: boolean) => void;
  setHotkey: (hotkey: string) => void;
  setRegionHotkey: (hotkey: string) => void;
  setUserNickname: (nickname: string) => void;
  setAiUrl: (url: string) => void;
  pickAiUrl: (url: string) => void;
  openWithAiUrl: (url: string) => void;
  dropAiUrl: (url: string) => void;
  followAiUrl: (url: string, mine?: boolean) => void;
  hydrateAiUrl: (url: string) => void;
  setByokModels: (models: ModelOption[]) => void;
  setByokGroupModels: (models: ModelOption[]) => void;
  setGeminiModels: (state: GeminiModelState) => void;
  setClaudeModels: (state: ClaudeModelState) => void;
  setChatgptModels: (state: ChatgptModelState) => void;
  setPerplexityModels: (state: PerplexityModelState) => void;
  setHiddenSources: (next: HiddenSources) => void;
}

const conversationIn = (content: string): ConversationDoc => notionConversation(content) ?? parseConversationDoc(content, conversationAliases());

export const useAppStore = create<AppState>((set, get) => ({
  status: 'idle',
  queue: { total: 0, current: 0, status: 'idle', items: [] },
  accountStatuses: initAccountStatuses(),
  logs: [],
  files: [],
  selectedFile: null,
  fileContent: null,
  contentFailed: false,
  parsedBlocks: null,
  conversation: null,
  selectedJustMade: false,
  pageId: 1,
  pendingTurns: {},
  returnedSends: {},
  unreadFilePaths: {},
  tempChatMode: false,
  tempChatId: 1,
  tempChatContent: null,
  tempChatBlocks: null,
  tempChatConversation: null,
  currentView: 'chat',
  lastMainView: 'chat',
  logLevelRequest: null,
  settingsCategoryRequest: null,
  knowledgeChatRequest: null,
  openKnowledgeId: null,
  knowledgeAskRequest: null,
  hotkey: '',
  regionHotkey: '',
  userNickname: '',
  aiUrl: DEFAULT_MODEL_URL,
  aiUrlLoaded: false,
  aiUrlOwn: false,
  savedAiUrl: DEFAULT_MODEL_URL,
  byokModels: [],
  byokGroupModels: [],
  byokModelsLoaded: false,
  geminiModels: null,
  claudeModels: null,
  chatgptModels: null,
  perplexityModels: null,
  hiddenProviders: [],
  hiddenByokIds: [],
  hiddenByokGroupIds: [],
  hiddenSourcesLoaded: false,
  layoutMode: 'stacked',
  markdownZoom: 100,
  imageToolsEnabled: true,
  showTokenUsage: true,
  showRecap: true,

  setStatus: (status) => set({ status }),
  setQueue: (queue) => set({ queue }),
  setAccountStatuses: (list) =>
    set((state) => {
      const accountStatuses = { ...state.accountStatuses };
      for (const status of list) accountStatuses[status.provider] = status.loggedIn;
      return { accountStatuses };
    }),
  setAccountStatus: (status) =>
    set((state) => ({
      accountStatuses: { ...state.accountStatuses, [status.provider]: status.loggedIn },
    })),
  appendLog: (msg) =>
    set((state) => {
      const logs = [...state.logs, msg];
      if (logs.length <= LOG_BUFFER_CAP) return { logs };
      return { logs: logs.slice(LOG_BUFFER_TRIM) };
    }),
  clearLogs: () => set({ logs: [] }),
  setFiles: (files, options) => {
    rememberLastActivity(files);
    set((state) => {
      const existingPaths = new Set(state.files.map((file) => file.path));
      const incomingPaths = new Set(files.map((file) => file.path));
      const nextUnread: Record<string, true> = {};

      for (const filePath of Object.keys(state.unreadFilePaths)) {
        if (incomingPaths.has(filePath)) nextUnread[filePath] = true;
      }

      if (options?.markUnread) {
        for (const file of files) {
          const isNewPath = !existingPaths.has(file.path);
          const isGeneratedOutput = /(?:^|-)\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}\.md$/i.test(file.name);
          if (isNewPath && isGeneratedOutput && file.path !== state.selectedFile?.path) {
            nextUnread[file.path] = true;
          }
        }
      }

      const selectionGone = Boolean(state.selectedFile) && !incomingPaths.has(state.selectedFile!.path);
      const cleared = selectionGone
        ? { selectedFile: null, fileContent: null, parsedBlocks: null, conversation: null }
        : {};

      return {
        files: keepUnchangedFiles(state.files, files),
        unreadFilePaths: sameKeys(state.unreadFilePaths, nextUnread) ? state.unreadFilePaths : nextUnread,
        returnedSends: returnedToListed(state.returnedSends, incomingPaths),
        ...cleared,
      };
    });
  },
  selectFile: (next, justMade = false) => set((state) => {
    const selectedFile = next && state.selectedFile && sameOutputFile(state.selectedFile, next) ? state.selectedFile : next;
    const samePath = Boolean(selectedFile?.path) && selectedFile?.path === state.selectedFile?.path;
    const content = samePath
      ? { fileContent: state.fileContent, parsedBlocks: state.parsedBlocks, conversation: state.conversation, selectedJustMade: state.selectedJustMade }
      : { fileContent: null, contentFailed: false, parsedBlocks: null, conversation: null, selectedJustMade: justMade, pageId: state.pageId + 1 };
    if (!selectedFile?.path || !state.unreadFilePaths[selectedFile.path]) {
      return { selectedFile, ...content, openKnowledgeId: null };
    }
    const nextUnread = { ...state.unreadFilePaths };
    delete nextUnread[selectedFile.path];
    return { selectedFile, ...content, unreadFilePaths: nextUnread, openKnowledgeId: null };
  }),
  markFileUnread: (filePath) => set((state) => (
    !filePath || state.unreadFilePaths[filePath] || state.selectedFile?.path === filePath
      ? state
      : { unreadFilePaths: { ...state.unreadFilePaths, [filePath]: true } }
  )),
  setFileContent: (fileContent) => set((state) => (fileContent === state.fileContent ? state : {
    fileContent,
    contentFailed: false,
    parsedBlocks: fileContent !== null ? parseMarkdownBlocks(fileContent) : null,
    conversation: fileContent !== null
      ? conversationIn(fileContent)
      : null,
  })),
  failFileContent: () => set({ fileContent: null, contentFailed: true, parsedBlocks: null, conversation: null }),
  addPendingTurn: (conversationPath, turn) => set((state) => ({
    pendingTurns: {
      ...state.pendingTurns,
      [conversationPath]: [...(state.pendingTurns[conversationPath] ?? []), turn],
    },
  })),
  clearPendingTurn: (sendId) => set((state) => {
    const pendingTurns: Record<string, PendingTurn[]> = {};
    for (const [key, turns] of Object.entries(state.pendingTurns)) {
      const remaining = turns.filter((turn) => turn.sendId !== sendId);
      if (remaining.length > 0) pendingTurns[key] = remaining;
    }
    return { pendingTurns };
  }),
  giveBack: (path, returned) => {
    if (!returned.text.trim() && returned.files.length === 0) return;
    const { files, selectedFile, returnedSends, markFileUnread } = get();
    const listed = new Set([...files.map((file) => file.path), selectedFile?.path ?? '']);
    set({ returnedSends: returnedToListed({ ...returnedSends, [path]: [...(returnedSends[path] ?? []), returned] }, listed) });
    if (listed.has(path)) markFileUnread(path);
  },
  giveBackSend: (sendId) => {
    const { pendingTurns, clearPendingTurn, giveBack, tempChatMode, tempChatId } = get();
    for (const [path, turns] of Object.entries(pendingTurns)) {
      const turn = turns.find((pending) => pending.sendId === sendId);
      if (!turn) continue;
      clearPendingTurn(sendId);
      const over = path === OVER_TEMP_CHAT_KEY;
      giveBack(over ? NEW_CONVERSATION_KEY : path, {
        text: turn.typed ?? turn.prompt,
        files: over ? [] : turn.attachmentFiles ?? [],
        ...(path === NEW_CONVERSATION_KEY && tempChatMode ? { temporary: tempChatId } : {}),
      });
    }
  },
  takeReturnedSends: (path) => {
    const { returnedSends: { [path]: returned = [], ...others }, tempChatId } = get();
    if (returned.length > 0) set({ returnedSends: others });
    return returned.map((one) => (one.temporary && one.temporary !== tempChatId ? { text: one.text, files: [] } : one));
  },
  setPendingTurnProgress: (sendId, progress) => set((state) => {
    let changed = false;
    const pendingTurns: Record<string, PendingTurn[]> = {};
    for (const [key, turns] of Object.entries(state.pendingTurns)) {
      pendingTurns[key] = turns.map((turn) => {
        if (turn.sendId !== sendId) return turn;
        changed = true;
        return { ...turn, progress };
      });
    }
    return changed ? { pendingTurns } : state;
  }),
  updatePendingShell: (sendId, patch) => set((state) => {
    let changed = false;
    const pendingTurns: Record<string, PendingTurn[]> = {};
    for (const [key, turns] of Object.entries(state.pendingTurns)) {
      pendingTurns[key] = turns.map((turn) => {
        if (turn.sendId !== sendId || !turn.shell) return turn;
        changed = true;
        return { ...turn, shell: { ...turn.shell, ...patch } };
      });
    }
    return changed ? { pendingTurns } : state;
  }),
  setTempChatMode: (tempChatMode) => set((state) => switchTempChat(state, tempChatMode)),
  leaveTempChat: () => {
    if (get().tempChatMode) window.electronAPI.setTempChatMode(false).catch(() => {});
    get().setTempChatMode(false);
  },
  setTempChatResult: (content, again = false) => set((state) => ({
    ...(again ? switchTempChat(state, true) : {}),
    tempChatContent: content,
    tempChatBlocks: parseMarkdownBlocks(content),
    tempChatConversation: parseConversationDoc(content, conversationAliases()),
    ...(again || !state.tempChatMode ? {} : { selectedFile: null, fileContent: null, parsedBlocks: null, conversation: null }),
  })),
  readHeadingsAgain: () => {
    const { fileContent, conversation, parsedBlocks, tempChatContent, tempChatConversation, tempChatBlocks } = get();
    const differs = (read: object, shown: object): boolean => JSON.stringify(read) !== JSON.stringify(shown);
    if (fileContent !== null) {
      const read = { conversation: conversationIn(fileContent), parsedBlocks: parseMarkdownBlocks(fileContent) };
      if (differs(read, { conversation, parsedBlocks })) set(read);
    }
    if (tempChatContent !== null) {
      const read = { tempChatConversation: parseConversationDoc(tempChatContent, conversationAliases()), tempChatBlocks: parseMarkdownBlocks(tempChatContent) };
      if (differs(read, { tempChatConversation, tempChatBlocks })) set(read);
    }
  },
  setView: (currentView) => {
    if (isMainView(currentView) && !isMainView(get().currentView)) closeSidebarDrawer();
    set((state) => ({
      currentView,
      lastMainView: isMainView(currentView) ? currentView : state.lastMainView,
    }));
  },
  closeSettings: () => set((state) => ({ currentView: state.lastMainView })),
  startKnowledgeChat: (knowledgeChatRequest) => {
    get().leaveTempChat();
    set({ currentView: 'chat', lastMainView: 'chat', openKnowledgeId: null, knowledgeChatRequest });
  },
  openKnowledge: (openKnowledgeId) => {
    if (openKnowledgeId) get().leaveTempChat();
    set((state) => (openKnowledgeId
      ? {
        currentView: 'chat',
        lastMainView: 'chat',
        openKnowledgeId,
        pageId: openKnowledgeId === state.openKnowledgeId ? state.pageId : state.pageId + 1,
        selectedFile: null,
        fileContent: null,
        parsedBlocks: null,
        conversation: null,
      }
      : { openKnowledgeId }));
  },
  clearKnowledgeChatRequest: () => set({ knowledgeChatRequest: null }),
  askKnowledgeFiles: (kbId, files) => set({ knowledgeAskRequest: { kbId, files } }),
  clearKnowledgeAskRequest: () => set({ knowledgeAskRequest: null }),
  openLogsFiltered: (levels, scope) => set({ currentView: 'logs', logLevelRequest: { levels, scope } }),
  clearLogLevelRequest: () => set({ logLevelRequest: null }),
  openSettingsCategory: (settingsCategoryRequest) => set({ currentView: 'settings', settingsCategoryRequest }),
  clearSettingsCategoryRequest: () => set({ settingsCategoryRequest: null }),
  setLayoutMode: (layoutMode) => {
    window.electronAPI.updateLayoutMode(layoutMode).catch(() => {});
    set({ layoutMode });
  },
  zoomInMarkdown: () => set((state) => createMarkdownZoomUpdate(state.markdownZoom + MD_ZOOM_STEP)),
  zoomOutMarkdown: () => set((state) => createMarkdownZoomUpdate(state.markdownZoom - MD_ZOOM_STEP)),
  resetMarkdownZoom: () => set(createMarkdownZoomUpdate(100)),
  applyReadingZoomCommand: (command) => {
    const store = get();
    if (command === 'in') return store.zoomInMarkdown();
    if (command === 'out') return store.zoomOutMarkdown();
    if (command === 'reset') store.resetMarkdownZoom();
  },
  setShowTokenUsage: (showTokenUsage) => {
    window.electronAPI.updateShowTokenUsage(showTokenUsage).catch(() => {});
    set({ showTokenUsage });
  },
  setShowRecap: (showRecap) => {
    window.electronAPI.updateShowRecap(showRecap).catch(() => {});
    set({ showRecap });
  },
  setHotkey: (hotkey) => set({ hotkey }),
  setRegionHotkey: (regionHotkey) => set({ regionHotkey }),
  setUserNickname: (userNickname) => set({ userNickname }),
  setAiUrl: (aiUrl) => set({ aiUrl, savedAiUrl: aiUrl, aiUrlLoaded: true, aiUrlOwn: false }),
  pickAiUrl: (aiUrl) => set({ aiUrl, savedAiUrl: aiUrl, aiUrlLoaded: true, aiUrlOwn: isWebClient() }),
  openWithAiUrl: (aiUrl) => set({ aiUrl, aiUrlOwn: true }),
  followAiUrl: (savedAiUrl, mine = false) => set((s) => ({ savedAiUrl, aiUrlLoaded: true, ...(s.aiUrlOwn && !mine ? {} : { aiUrl: savedAiUrl }) })),
  dropAiUrl: (url) => set((s) => {
    const savedAiUrl = s.savedAiUrl === url ? DEFAULT_MODEL_URL : s.savedAiUrl;
    return { savedAiUrl, ...(s.aiUrl === url ? { aiUrl: savedAiUrl, aiUrlOwn: false } : {}) };
  }),
  hydrateAiUrl: (aiUrl) => set((s) => (s.aiUrlLoaded ? s : { savedAiUrl: aiUrl, aiUrlLoaded: true, ...(s.aiUrlOwn ? {} : { aiUrl }) })),
  setByokModels: (byokModels) => set({ byokModels, byokModelsLoaded: true }),
  setByokGroupModels: (byokGroupModels) => set({ byokGroupModels }),
  setGeminiModels: (geminiModels) => set({ geminiModels }),
  setClaudeModels: (claudeModels) => set({ claudeModels }),
  setChatgptModels: (chatgptModels) => set({ chatgptModels }),
  setPerplexityModels: (perplexityModels) => set({ perplexityModels }),
  setHiddenSources: (next) => set({
    hiddenProviders: next.providers,
    hiddenByokIds: next.byokIds,
    hiddenByokGroupIds: next.byokGroupIds,
    hiddenSourcesLoaded: true,
  }),
}));
