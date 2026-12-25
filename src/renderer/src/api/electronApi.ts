import type { ChatRun } from '../../../shared/chatRuns';
import type { AccessRequest, AgentAccessView } from '../../../shared/agentAccess';
import type { ConfirmReply, FormAnswer, FormPreviewReply } from '../../../shared/actionForm';
import type { WidgetQuery, WidgetReply } from '../../../shared/widgets/turnWidgets';
import type { GeminiModelChoice, GeminiModelState } from '../../../shared/geminiModels';
import type { ClaudeModelChoice, ClaudeModelState } from '../../../shared/claudeModels';
import type { ChatgptModelChoice, ChatgptModelState } from '../../../shared/chatgptModels';
import type { PerplexityModelChoice, PerplexityModelState } from '../../../shared/perplexityModels';
import type { McpFlowToolsRequest, McpFlowToolsResult } from '../../../shared/mcpFlowStep';
import type { AiNameRequest, AiNameResult } from '../../../shared/aiName';
import type {
  FlowAssistEditRequest, FlowAssistEditResult, FlowAssistExplainRequest, FlowAssistExplainResult, FlowAssistNamesRequest, FlowAssistNamesResult, FlowAssistKeysRequest, FlowAssistKeysResult,
} from '../../../shared/flowAssist';
import type { PromptAuthorRequest, PromptAuthorResult } from '../../../shared/promptAuthor';
import type { MemoryEditResult, MemoryNote, BotSelfChange, UserMemorySnapshot } from '../../../shared/userMemory';
import type { AgentSkillView, BundledSkillChange, SkillImportResult, SkillImportSource, SkillInstallResult, SkillSaveResult } from '../../../shared/agentSkills';
import type { TrustedCommand } from '../../../shared/trustedCommands';
import type {
  SkillDraftProgress, SkillDraftRequest, SkillDraftResult, SkillFilesView, SkillTestRequest,
  SkillTestResult, SkillTextFiles, SkillTryRequest, SkillTryResult,
} from '../../../shared/skillAuthoring';
import type {
  BotApprovePairingRequest,
  BotApprovePairingResult,
  BotSetBlockedRequest,
  BotSetBlockedResult,
  BotSetDefaultGrantsRequest,
  BotSetDefaultGrantsResult,
  BotSetGroupPermissionsRequest,
  BotSetGroupPermissionsResult,
  BotSetPermissionsRequest,
  BotSetPermissionsResult,
} from '../../../shared/botPermissions';
import type {
  MemoryCurateApplyResult,
  MemoryCuratePick,
  MemoryCurateProposeRequest,
  MemoryCurateProposeResult,
} from '../../../shared/memoryCurate';
import type { MemoryExportFileResult, MemoryImportResult } from '../../../shared/memoryTransfer';
import type { WritingToolsProgress, WritingToolsRequest, WritingToolsResult } from '../../../shared/writingTools';
import type {
  FlowSortApplyResult,
  FlowSortPick,
  FlowSortProposeRequest,
  FlowSortProposeResult,
  FlowSortUndoResult,
} from '../../../shared/flowFolderSort';
import type { ConversationMenuCommandEvent, ConversationMenuTarget } from '../../../shared/conversationMenu';
import type { DocAssistantProgress, DocAssistantRequest, DocAssistantResult } from '../../../shared/docAssistant';
import type {
  ConversationTranslateProgress, ConversationTranslateRequest, ConversationTranslateResult,
  TranslateProgress, TranslateRequest, TranslateResult, TurnTranslationRequest, TurnTranslationResult,
} from '../../../shared/translate';
import type { YtdlToolsState } from '../../../shared/ytdl';
import type { ManagedToolId, ManagedToolState } from '../../../shared/managedTools';
import type { BotDownloadCap, DownloadsKeep } from '../../../shared/downloads';
import type { StoryStyle } from '../../../shared/storyPrompts';
import type { TelegramLargeUploadInput, TelegramLargeUploadResult } from '../../../shared/telegramUpload';
import type { ConversationHistoryList, ConversationRestoreResult } from '../../../shared/conversationHistory';
import type { ConversationMovedEvent, ConversationMoveResult } from '../../../shared/conversationMove';
import type { ConversationFolder, FolderActionResult, FolderDeleteResult } from '../../../shared/conversationFolders';
import type { FlowFolder, FlowFolderDeleteResult, FlowFolderMoveResult, FlowFolderResult } from '../../../shared/flowFolders';
import type { FlowFolderRunStartResult, FlowFolderRunState } from '../../../shared/flowFolderRun';
import type { SidebarViewPrefs } from '../../../shared/sidebarView';
import type { LinkRecognitionState, LinkRecognitionTarget } from '../../../shared/linkRecognition';
import type {
  NotionBrowseResult,
  NotionDocStatus,
  NotionImportResult,
  NotionPullResult,
  NotionPushResult,
  NotionSearchResult,
} from '../../../shared/notion/notionSyncTypes';
import type { FlowSaveReply, FlowSaveSource, FlowVersionList, FlowVersionRestoreResult } from '../../../shared/flowVersions';
import type {
  MarkdownExportResult,
  AccountStatus,
  SiteAccount,
  SiteAccountStatus,
  NetflixBrowserList,
  NetflixBrowserPick,
  AgentConfirmChoice,
  AgentConfirmPayload,
  AttachmentStashRequest,
  AuthProvider,
  BackupCategoryId,
  BackupCategoryInfo,
  BackupExportResult,
  BackupImportResult,
  BackupInspectResult,
  BotBuiltinCommands,
  BotByokCommandInfo,
  BotLlmDirectConfig,
  LinkAnalysisPreferences,
  ByokConnectionProbe,
  ByokGroupSaveRequest,
  ByokInstanceSaveRequest,
  ByokModelsResult,
  ByokSettingsSnapshot,
  McpServerView,
  McpServerSaveRequest,
  McpServerActionResult,
  ByokTestResult,
  ByokKeyTestResult,
  CaptureSettings,
  QuickExportSettings,
  ChatCommandResult,
  ComposerEditorEventPayload,
  ExternalEditorSettings,
  ScraperPickRequest,
  ScraperPickResult,
  FlowDefinition,
  SchedulePreview,
  TriggerConfig,
  FlowExecutionEvent,
  FlowExecutionLog,
  FlowExecutionResult,
  FlowBuildBlocker,
  FlowBuildOutcome,
  FlowBuildPayload,
  FlowBuildRequestPayload,
  SkillType,
  HiddenSources,
  MarkdownCaptureRequest,
  BatchCaptureFormat,
  BatchCaptureItem,
  BatchCaptureProgress,
  BatchCaptureResult,
  ZipExportResult,
  ShareLinkRequest,
  ShareLinkResult,
  ShareSettings,
  MetricsSnapshot,
  NotifyEventPrefs,
  OutputFile,
  TrashedConversation,
  TrashResult,
  ResponseEditRequest,
  ResponseEditResult,
  RestorePointInfo,
  PromptRewindRequest,
  PromptRewindResult,
  FailedTurnDropRequest,
  FailedTurnDropResult,
  StartedConversation,
  ConversationImportResult,
  StashedAttachment,
  TurnFileAction,
  PromptPreferences,
  ChatTurnEvent,
  ShellInfo,
  ShellOutputEvent,
  ShellRunReply,
  ShellRunRequest,
  PromptTriggerOptions,
  Provider,
  QueueState,
  AgentCommandResult,
  AgentRunState,
  AgentRunSummary,
  AgentTracePayload,
  SecretHealth,
  SecretTarget,
  SelectPathRequest,
  SelectPathResult,
  TempChatResult,
  BotProviderCommand,
  TelegramRuntimeSnapshot,
  TelegramSettingsSnapshot,
  LineSettingsSnapshot,
  LineChatListResult,
  LineSelfTargetListResult,
  LineAccountsResult,
  LineLoginResult,
  LineLoginStart,
  LineRuntimeSnapshot,
  SocketBotActionResult,
  SocketBotPlatform,
  SocketBotRuntimeSnapshot,
  SocketBotSettingsSnapshot,
  LineCredentialsUpdate,
  EmailSettingsSnapshot,
  DataKeyStatus,
  MailAccountInput,
  MailAccountSaveResult,
  UpdateAvailablePayload,
  UpdateSource,
  UiNotificationPayload,
  HotkeyBindResult,
} from '../../../shared/types';
import type {
  PersonSaveResult, YobiApiActionResult, YobiApiKeyResult, YobiApiServerPatch, YobiApiSnapshot, YobiConnectRequest, YobiConnectResult, YobiJoinAs, YobiJoinResult, YobiLoginResult,
} from '../../../shared/yobiApi';
import type { PersonConversationDoc, PersonDirectoryEntry, PersonPatch } from '../../../shared/people';
import type { BotAudienceSnapshot, BotPlatform, ReadingZoomCommand, TrackpadGestureEvent } from '../../../shared/types';
import type { StepProgress } from '../../../shared/stepProgress';
import type { CalendarSaveRequest, CalendarSaveResult, CalendarSummary, CalendarTestRequest, CalendarTestResult } from '../../../shared/calendars';
import type { CalDavAccountInput, CalDavRefreshResult, CalDavSaveResult, CalDavSnapshot } from '../../../shared/calDav';
import type { FlowMetricsSnapshot } from '../../../shared/flowMetrics';
import type { ScheduleHabit } from '../../../shared/flowHabits';
import type { LogHistoryRequest, LogHistoryResult } from '../../../shared/logLine';
import type { ConversationTokenStats } from '../../../shared/tokenEstimate';
import type { FeedDiscoveryResult, FeedPreviewRequest, FeedPreviewResult } from '../../../shared/feedPreview';
import type { FeedKindsRequest, FeedKindsResult, FeedSkipTryRequest, FeedSkipTryResult, SkippedArticle } from '../../../shared/feedSkip';
import type { PttBoardChoice, PttBoardPreviewRequest, PttBoardPreviewResult } from '../../../shared/pttBoard';
import type { PricePagePreview, PricePageRequest } from '../../../shared/pricePage';
import type { KnowledgeBase, KnowledgeFileScope } from '../../../shared/knowledgeBase';
import type {
  KnowledgeAnalysisEvent,
  KnowledgeFile,
  KnowledgeFileDetail,
  KnowledgeFilePreview,
  KnowledgeImportResult,
  KnowledgeSaveError,
  KnowledgeSaveRequest,
  KnowledgeSearchResult,
  KnowledgeStatus,
} from '../../../shared/knowledgeStatus';

import type { ShortcutOverride } from '../../../shared/shortcuts';

export const conversationHistoryApi = {
  list: (filePath: string): Promise<ConversationHistoryList> => window.electronAPI.listConversationVersions(filePath),
  get: (filePath: string, vid: string): Promise<string | null> => window.electronAPI.getConversationVersion(filePath, vid),
  restore: (filePath: string, vid: string): Promise<ConversationRestoreResult> =>
    window.electronAPI.restoreConversationVersion(filePath, vid),
  deleteVersion: (filePath: string, vid: string): Promise<boolean> =>
    window.electronAPI.deleteConversationVersion(filePath, vid),
  deleteAll: (filePath: string): Promise<boolean> => window.electronAPI.deleteConversationVersions(filePath),
  keepBeforeReload: (filePath: string, previous: string): Promise<boolean> =>
    window.electronAPI.keepConversationBeforeReload(filePath, previous),
};

export const notionApi = {
  connected: (): Promise<boolean> => window.electronAPI.notionConnected(),
  search: (query: string): Promise<NotionSearchResult> => window.electronAPI.notionSearch(query),
  browse: (cursor: string | null = null): Promise<NotionBrowseResult> => window.electronAPI.notionBrowse(cursor),
  importPage: (input: string): Promise<NotionImportResult> => window.electronAPI.notionImport(input),
  status: (filePath: string): Promise<NotionDocStatus | null> => window.electronAPI.notionStatus(filePath),
  pull: (filePath: string): Promise<NotionPullResult> => window.electronAPI.notionPull(filePath),
  push: (filePath: string, ids: string[], title: string | null): Promise<NotionPushResult> =>
    window.electronAPI.notionPush(filePath, ids, title),
  resolve: (filePath: string, key: string, choice: 'mine' | 'theirs'): Promise<boolean> =>
    window.electronAPI.notionResolve(filePath, key, choice),
  revert: (filePath: string, id: string): Promise<boolean> => window.electronAPI.notionRevert(filePath, id),
};

export const managedToolsApi = {
  getAll: (): Promise<ManagedToolState[]> => window.electronAPI.managedToolsGet(),
  install: (id: ManagedToolId): Promise<ManagedToolState[]> => window.electronAPI.managedToolsInstall(id),
  checkUpdate: (id: ManagedToolId): Promise<ManagedToolState[]> => window.electronAPI.managedToolsCheckUpdate(id),
  remove: (id: ManagedToolId): Promise<ManagedToolState[]> => window.electronAPI.managedToolsRemove(id),
  setCustom: (id: ManagedToolId, file: string | null): Promise<ManagedToolState[]> => window.electronAPI.managedToolsSetCustom(id, file),
  onState: (cb: (state: ManagedToolState) => void): (() => void) => window.electronAPI.onManagedToolState(cb),
};

export const ytdlToolsApi = {
  get: (): Promise<YtdlToolsState> => window.electronAPI.ytdlToolsGet(),
  install: (): Promise<YtdlToolsState> => window.electronAPI.ytdlToolsInstall(),
  checkUpdate: (): Promise<YtdlToolsState> => window.electronAPI.ytdlToolsCheckUpdate(),
  remove: (): Promise<YtdlToolsState> => window.electronAPI.ytdlToolsRemove(),
  setCustom: (paths: { ytdlp: string; ffmpegDir: string } | null): Promise<YtdlToolsState> =>
    window.electronAPI.ytdlToolsSetCustom(paths),
  setNightly: (on: boolean): Promise<YtdlToolsState> => window.electronAPI.ytdlToolsSetNightly(on),
  onState: (cb: (state: YtdlToolsState) => void): (() => void) => window.electronAPI.onYtdlToolsState(cb),
  getDownloadsKeep: (): Promise<DownloadsKeep> => window.electronAPI.getDownloadsKeep(),
  setDownloadsKeep: (choice: DownloadsKeep): Promise<DownloadsKeep> => window.electronAPI.setDownloadsKeep(choice),
  getBotDownloadCap: (): Promise<BotDownloadCap> => window.electronAPI.getBotDownloadCap(),
  getBotUserDownloadCaps: (): Promise<Record<string, BotDownloadCap>> => window.electronAPI.getBotUserDownloadCaps(),
  setBotUserDownloadCap: (request: { platform: string; userId: string; cap: BotDownloadCap | null }): Promise<Record<string, BotDownloadCap>> => (
    window.electronAPI.setBotUserDownloadCap(request)
  ),
  setBotDownloadCap: (choice: BotDownloadCap): Promise<BotDownloadCap> => window.electronAPI.setBotDownloadCap(choice),
};

export const fileApi = {
  getList: (): Promise<OutputFile[]> => window.electronAPI.getFileList(),
  search: (query: string): Promise<OutputFile[]> => window.electronAPI.searchFileList(query),
  getContent: (filePath: string): Promise<string | null> => window.electronAPI.getFileContent(filePath),
  deleteFile: (filePath: string): Promise<TrashResult> => window.electronAPI.deleteFile(filePath),
  deleteFiles: (filePaths: string[]): Promise<TrashResult> => window.electronAPI.deleteFiles(filePaths),
  deleteFilesPermanently: (filePaths: string[]): Promise<number> => window.electronAPI.deleteFilesPermanently(filePaths),
  deleteAll: (): Promise<number> => window.electronAPI.deleteAllFiles(),
  updateH1: (filePath: string, title: string): Promise<boolean> => window.electronAPI.updateFileH1(filePath, title),
  setPinned: (paths: string[], pinned: boolean): Promise<number> =>
    window.electronAPI.setConversationsPinned({ paths, pinned }),
  editTurnResponse: (request: ResponseEditRequest): Promise<ResponseEditResult> =>
    window.electronAPI.editTurnResponse(request),
  rewindConversation: (request: PromptRewindRequest): Promise<PromptRewindResult> =>
    window.electronAPI.rewindConversation(request),
  dropFailedTurn: (request: FailedTurnDropRequest): Promise<FailedTurnDropResult> =>
    window.electronAPI.dropFailedTurn(request),
  startConversation: (prompt: string): Promise<StartedConversation | null> =>
    window.electronAPI.startConversation(prompt),
  importConversations: (filePaths: string[]): Promise<ConversationImportResult> =>
    window.electronAPI.importConversations(filePaths),
  startDrag: (filePaths: string[]): void => window.electronAPI.startFileDrag(filePaths),
  moveConversations: (filePaths: string[], folder: string): Promise<ConversationMoveResult> =>
    window.electronAPI.moveConversations(filePaths, folder),
  showInFolder: (filePath: string): Promise<void> => window.electronAPI.showInFolder(filePath),
  exportMarkdown: (filePath: string): Promise<MarkdownExportResult> =>
    window.electronAPI.exportConversationMarkdown(filePath),
  openPath: (filePath: string): Promise<boolean> => window.electronAPI.openPath(filePath),
  openWith: (filePath: string): Promise<boolean> => window.electronAPI.openFileWith(filePath),
  turnFileAction: (action: TurnFileAction, filePath: string): Promise<boolean> =>
    window.electronAPI.turnFileAction(action, filePath),
  copyFiles: (filePaths: string[]): Promise<number> => window.electronAPI.copyFilesToClipboard(filePaths),
  exportZip: (filePaths: string[]): Promise<ZipExportResult> => window.electronAPI.exportFilesZip(filePaths),
  batchCapture: (format: BatchCaptureFormat, items: BatchCaptureItem[]): Promise<BatchCaptureResult> =>
    window.electronAPI.batchCaptureStart(format, items),
  stopBatchCapture: (): Promise<boolean> => window.electronAPI.batchCaptureStop(),
  onBatchCaptureProgress: (cb: (progress: BatchCaptureProgress) => void): (() => void) =>
    window.electronAPI.onBatchCaptureProgress(cb),
};

export const conversationMenuApi = {
  setTarget: (target: ConversationMenuTarget | null): Promise<boolean> => window.electronAPI.setConversationMenuTarget(target),
  onCommand: (cb: (event: ConversationMenuCommandEvent) => void) => window.electronAPI.onConversationMenuCommand(cb),
};

export const trashApi = {
  list: (): Promise<TrashedConversation[]> => window.electronAPI.listTrash(),
  restore: (trashIds: string[]): Promise<string[]> => window.electronAPI.restoreFromTrash(trashIds),
  purge: (trashIds: string[] | 'all'): Promise<number> => window.electronAPI.purgeTrash(trashIds),
  onChanged: (cb: (count: number) => void): (() => void) => window.electronAPI.onTrashChanged(cb),
};

export const folderApi = {
  list: (): Promise<ConversationFolder[]> => window.electronAPI.listFolders(),
  create: (name: string): Promise<FolderActionResult> => window.electronAPI.createFolder(name),
  recreate: (name: string): Promise<FolderActionResult> => window.electronAPI.createFolder(name, { restoring: true }),
  rename: (from: string, to: string): Promise<FolderActionResult> => window.electronAPI.renameFolder(from, to),
  remove: (name: string): Promise<FolderDeleteResult> => window.electronAPI.deleteFolder(name),
  onChanged: (cb: (folders: ConversationFolder[]) => void): (() => void) => window.electronAPI.onFolderListChanged(cb),
};

export const flowFolderApi = {
  list: (): Promise<FlowFolder[]> => window.electronAPI.listFlowFolders(),
  create: (name: string): Promise<FlowFolderResult> => window.electronAPI.createFlowFolder(name),
  restore: (name: string, flowIds: string[]): Promise<FlowFolderResult> => window.electronAPI.createFlowFolder(name, flowIds),
  rename: (from: string, to: string): Promise<FlowFolderResult> => window.electronAPI.renameFlowFolder(from, to),
  remove: (name: string): Promise<FlowFolderDeleteResult> => window.electronAPI.deleteFlowFolder(name),
  move: (flowIds: string[], folder: string, before?: string): Promise<FlowFolderMoveResult> =>
    window.electronAPI.moveFlowsToFolder(flowIds, folder, before),
  onChanged: (cb: (folders: FlowFolder[]) => void): (() => void) => window.electronAPI.onFlowFoldersChanged(cb),
  run: (folder: string): Promise<FlowFolderRunStartResult> => window.electronAPI.runFlowFolder(folder),
  stopRun: (folder: string): Promise<boolean> => window.electronAPI.stopFlowFolderRun(folder),
  listRuns: (): Promise<FlowFolderRunState[]> => window.electronAPI.listFlowFolderRuns(),
  onRunsChanged: (cb: (states: FlowFolderRunState[]) => void): (() => void) => window.electronAPI.onFlowFolderRunsChanged(cb),
  getSortModel: (): Promise<string> => window.electronAPI.getFlowSortModel(),
  proposeSort: (request: FlowSortProposeRequest): Promise<FlowSortProposeResult> => window.electronAPI.proposeFlowSort(request),
  cancelSort: (): Promise<boolean> => window.electronAPI.cancelFlowSort(),
  applySort: (proposalId: string, picks: FlowSortPick[]): Promise<FlowSortApplyResult> =>
    window.electronAPI.applyFlowSort(proposalId, picks),
  undoSort: (): Promise<FlowSortUndoResult> => window.electronAPI.undoFlowSort(),
};

export const sidebarViewApi = {
  get: (): Promise<SidebarViewPrefs> => window.electronAPI.getSidebarView(),
  update: (patch: Partial<SidebarViewPrefs>): Promise<SidebarViewPrefs> => window.electronAPI.updateSidebarView(patch),
};

export const settingsApi = {
  openLanguagesFolder: (): Promise<boolean> => window.electronAPI.openLanguagesFolder(),
  getHotkey: (): Promise<string> => window.electronAPI.getHotkey(),
  updateHotkey: (hotkey: string): Promise<HotkeyBindResult> => window.electronAPI.updateHotkey(hotkey),
  getRegionHotkey: (): Promise<string> => window.electronAPI.getRegionHotkey(),
  updateRegionHotkey: (hotkey: string): Promise<HotkeyBindResult> => window.electronAPI.updateRegionHotkey(hotkey),
  setHotkeyPaused: (paused: boolean): Promise<boolean> => window.electronAPI.setHotkeyPaused(paused),
  getShortcuts: (): Promise<Record<string, ShortcutOverride>> => window.electronAPI.getShortcuts(),
  updateShortcuts: (changes: Record<string, ShortcutOverride | null>): Promise<Record<string, ShortcutOverride>> =>
    window.electronAPI.updateShortcuts(changes),
  getAiUrl: (): Promise<string> => window.electronAPI.getAiUrl(),
  updateAiUrl: (url: string): Promise<boolean> => window.electronAPI.updateAiUrl(url),
  onAiUrlChanged: (cb: (url: string, mine?: boolean) => void): (() => void) => window.electronAPI.onAiUrlChanged(cb),
  onSettingsChanged: (cb: () => void): (() => void) => window.electronAPI.onSettingsChanged(cb),
  getHiddenSources: (): Promise<HiddenSources> => window.electronAPI.getHiddenSources(),
  updateHiddenSources: (next: HiddenSources): Promise<{ ok: boolean }> =>
    window.electronAPI.updateHiddenSources(next),
  getPromptPreferences: (): Promise<PromptPreferences> => window.electronAPI.getPromptPreferences(),
  updatePromptPreferences: (prefs: Partial<PromptPreferences>): Promise<boolean> =>
    window.electronAPI.updatePromptPreferences(prefs),
  getYoutubePrompt: (): Promise<string> => window.electronAPI.getYoutubePrompt(),
  updateYoutubePrompt: (prompt: string): Promise<boolean> => window.electronAPI.updateYoutubePrompt(prompt),
  getStoryStyle: (): Promise<StoryStyle> => window.electronAPI.getStoryStyle(),
  updateStoryStyle: (style: StoryStyle): Promise<StoryStyle> => window.electronAPI.updateStoryStyle(style),
  generatePromptDraft: (request: PromptAuthorRequest): Promise<PromptAuthorResult> => window.electronAPI.generatePromptDraft(request),
  cancelPromptDraft: (id: string): Promise<boolean> => window.electronAPI.cancelPromptDraft(id),
  getLinkAnalysisPreferences: (): Promise<LinkAnalysisPreferences> => window.electronAPI.getLinkAnalysisPreferences(),
  updateLinkAnalysisPreferences: (prefs: Partial<LinkAnalysisPreferences>): Promise<LinkAnalysisPreferences> => window.electronAPI.updateLinkAnalysisPreferences(prefs),
  getSyncSystemLanguageToModel: (): Promise<boolean> => window.electronAPI.getSyncSystemLanguageToModel(),
  updateSyncSystemLanguageToModel: (enabled: boolean): Promise<boolean> =>
    window.electronAPI.updateSyncSystemLanguageToModel(enabled),
  getOneShotTemporaryChat: (): Promise<boolean> => window.electronAPI.getOneShotTemporaryChat(),
  updateOneShotTemporaryChat: (enabled: boolean): Promise<boolean> =>
    window.electronAPI.updateOneShotTemporaryChat(enabled),
  getProviderFallback: (): Promise<boolean> => window.electronAPI.getProviderFallback(),
  updateProviderFallback: (enabled: boolean): Promise<boolean> =>
    window.electronAPI.updateProviderFallback(enabled),
  getNotifyOnComplete: (): Promise<boolean> => window.electronAPI.getNotifyOnComplete(),
  updateNotifyOnComplete: (enabled: boolean): Promise<boolean> =>
    window.electronAPI.updateNotifyOnComplete(enabled),
  getNotifyEvents: (): Promise<NotifyEventPrefs> => window.electronAPI.getNotifyEvents(),
  updateNotifyEvents: (prefs: Partial<NotifyEventPrefs>): Promise<NotifyEventPrefs> =>
    window.electronAPI.updateNotifyEvents(prefs),
  getNotifyRefused: (): Promise<boolean> => window.electronAPI.getNotifyRefused(),
  openNotifySystemSettings: (): Promise<void> => window.electronAPI.openNotifySystemSettings(),
  getCloseToTray: (): Promise<boolean> => window.electronAPI.getCloseToTray(),
  updateCloseToTray: (enabled: boolean): Promise<boolean> =>
    window.electronAPI.updateCloseToTray(enabled),
  getLaunchAtStartup: (): Promise<boolean> => window.electronAPI.getLaunchAtStartup(),
  updateLaunchAtStartup: (enabled: boolean): Promise<boolean> =>
    window.electronAPI.updateLaunchAtStartup(enabled),
  getResponseTimeout: (): Promise<number> => window.electronAPI.getResponseTimeout(),
  updateResponseTimeout: (ms: number): Promise<boolean> =>
    window.electronAPI.updateResponseTimeout(ms),
  resetSettings: () => window.electronAPI.resetSettings(),
  getLayoutMode: (): Promise<string> => window.electronAPI.getLayoutMode(),
  getShowTokenUsage: (): Promise<boolean> => window.electronAPI.getShowTokenUsage(),
  getShowRecap: (): Promise<boolean> => window.electronAPI.getShowRecap(),
  getLinkRecognition: (): Promise<LinkRecognitionState> => window.electronAPI.getLinkRecognition(),
  setLinkRecognition: (target: LinkRecognitionTarget, on: boolean): Promise<LinkRecognitionState> =>
    window.electronAPI.setLinkRecognition(target, on),
  onLinkRecognitionChanged: (cb: (state: LinkRecognitionState) => void) => window.electronAPI.onLinkRecognitionChanged(cb),
  getMarkdownZoom: (): Promise<number> => window.electronAPI.getMarkdownZoom(),
  onReadingZoomCommand: (cb: (command: ReadingZoomCommand) => void) => window.electronAPI.onReadingZoomCommand(cb),
  getCaptureSettings: (): Promise<CaptureSettings> => window.electronAPI.getCaptureSettings(),
  updateCaptureSettings: (settings: Partial<CaptureSettings>): Promise<boolean> => window.electronAPI.updateCaptureSettings(settings),
  getQuickExport: (): Promise<QuickExportSettings> => window.electronAPI.getQuickExport(),
  updateQuickExport: (settings: QuickExportSettings): Promise<HotkeyBindResult> => window.electronAPI.updateQuickExport(settings),
};

export const tempChatApi = {
  getMode: (): Promise<boolean> => window.electronAPI.getTempChatMode(),
  setMode: (enabled: boolean): Promise<boolean> => window.electronAPI.setTempChatMode(enabled),
};

export const metricsApi = {
  get: (): Promise<MetricsSnapshot> => window.electronAPI.getMetrics(),
  getConversationTokens: (): Promise<ConversationTokenStats> => window.electronAPI.getConversationTokenStats(),
  reset: (): Promise<MetricsSnapshot> => window.electronAPI.resetMetrics(),
  getEnabled: (): Promise<boolean> => window.electronAPI.getMetricsEnabled(),
  updateEnabled: (enabled: boolean): Promise<boolean> => window.electronAPI.updateMetricsEnabled(enabled),
};

export const flowMetricsApi = {
  get: (): Promise<FlowMetricsSnapshot> => window.electronAPI.getFlowMetrics(),
  habit: (flowId: string): Promise<ScheduleHabit | null> => window.electronAPI.getFlowHabit(flowId),
  dismissHabit: (flowId: string): Promise<void> => window.electronAPI.dismissFlowHabit(flowId),
};

export const telegramApi = {
  getSettings: (): Promise<TelegramSettingsSnapshot> => window.electronAPI.getTelegramSettings(),
  updateEnabled: (enabled: boolean): Promise<boolean> => window.electronAPI.updateTelegramEnabled(enabled),
  updateToken: (token: string) => window.electronAPI.updateTelegramBotToken(token),
  updateLargeUpload: (input: TelegramLargeUploadInput): Promise<TelegramLargeUploadResult> =>
    window.electronAPI.updateTelegramLargeUpload(input),
  clearLargeUpload: (): Promise<TelegramLargeUploadResult> => window.electronAPI.clearTelegramLargeUpload(),
  testLargeUpload: (input: TelegramLargeUploadInput): Promise<TelegramLargeUploadResult> =>
    window.electronAPI.testTelegramLargeUpload(input),
  updateAllowGroupCommands: (enabled: boolean): Promise<boolean> =>
    window.electronAPI.updateTelegramAllowGroupCommands(enabled),
  updateReplaceLinkMessage: (enabled: boolean): Promise<boolean> =>
    window.electronAPI.updateTelegramReplaceLinkMessage(enabled),
  updateLlmDirect: (config: BotLlmDirectConfig): Promise<boolean> =>
    window.electronAPI.updateTelegramLlmDirect(config),
  generatePairingCode: () => window.electronAPI.generateTelegramPairingCode(),
  revokePairingCode: (code: string): Promise<boolean> =>
    window.electronAPI.revokeTelegramPairingCode(code),
  unpairUser: (userId: number): Promise<boolean> => window.electronAPI.unpairTelegramUser(userId),
  forgetChannel: (chatId: number): Promise<boolean> => window.electronAPI.forgetTelegramChannel(chatId),
  onRuntime: (cb: (snapshot: TelegramRuntimeSnapshot) => void) =>
    window.electronAPI.onTelegramRuntime(cb),
};

export const botApi = {
  reconnect: (platform: BotPlatform): Promise<void> => window.electronAPI.reconnectBot(platform),
  getProviderCommands: (): Promise<Record<Provider, BotProviderCommand>> =>
    window.electronAPI.getBotProviderCommands(),
  updateProviderCommands: (commands: Record<Provider, BotProviderCommand>): Promise<boolean> =>
    window.electronAPI.updateBotProviderCommands(commands),
  getBuiltinCommands: (): Promise<BotBuiltinCommands> =>
    window.electronAPI.getBotBuiltinCommands(),
  updateBuiltinCommands: (commands: BotBuiltinCommands): Promise<boolean> =>
    window.electronAPI.updateBotBuiltinCommands(commands),
  getByokCommands: (): Promise<BotByokCommandInfo[]> =>
    window.electronAPI.getBotByokCommands(),
  setByokCommandEnabled: (id: string, enabled: boolean): Promise<boolean> =>
    window.electronAPI.updateBotByokCommand(id, enabled),
  setPermissions: (request: BotSetPermissionsRequest): Promise<BotSetPermissionsResult> =>
    window.electronAPI.setBotPermissions(request),
  setDefaultGrants: (request: BotSetDefaultGrantsRequest): Promise<BotSetDefaultGrantsResult> =>
    window.electronAPI.setBotDefaultGrants(request),
  setGroupPermissions: (request: BotSetGroupPermissionsRequest): Promise<BotSetGroupPermissionsResult> =>
    window.electronAPI.setBotGroupPermissions(request),
  setBlocked: (request: BotSetBlockedRequest): Promise<BotSetBlockedResult> =>
    window.electronAPI.setBotBlocked(request),
  approvePairingRequest: (request: BotApprovePairingRequest): Promise<BotApprovePairingResult> =>
    window.electronAPI.approveBotPairingRequest(request),
  getAudience: (platform: BotPlatform): Promise<BotAudienceSnapshot> =>
    window.electronAPI.getBotAudience(platform),
};

export type LineImageRelay = NonNullable<Parameters<typeof window.electronAPI.lineImageRelays>[0]>;

export const lineApi = {
  imageRelays: (update?: LineImageRelay): Promise<LineImageRelay[]> => window.electronAPI.lineImageRelays(update),
  getSettings: (): Promise<LineSettingsSnapshot> => window.electronAPI.getLineSettings(),
  listChats: (account?: string): Promise<LineChatListResult> => window.electronAPI.listLineChats(account),
  listSelfTargets: (account?: string): Promise<LineSelfTargetListResult> => window.electronAPI.listLineSelfTargets(account),
  updateEnabled: (enabled: boolean): Promise<{ ok: boolean; message?: string }> =>
    window.electronAPI.updateLineEnabled(enabled),
  updateCredentials: (creds: LineCredentialsUpdate): Promise<{ ok: boolean; message?: string }> =>
    window.electronAPI.updateLineCredentials(creds),
  updatePort: (port: number): Promise<{ ok: boolean; message?: string }> =>
    window.electronAPI.updateLinePort(port),
  updateLlmDirect: (config: BotLlmDirectConfig): Promise<{ ok: boolean; snapshot: LineSettingsSnapshot }> =>
    window.electronAPI.updateLineLlmDirect(config),
  generatePairingCode: (): Promise<{ ok: boolean; snapshot: LineSettingsSnapshot }> =>
    window.electronAPI.generateLinePairingCode(),
  revokePairingCode: (code: string): Promise<{ ok: boolean; snapshot: LineSettingsSnapshot }> =>
    window.electronAPI.revokeLinePairingCode(code),
  unpairUser: (userId: string): Promise<{ ok: boolean; snapshot: LineSettingsSnapshot }> =>
    window.electronAPI.unpairLineUser(userId),
  refreshAccount: (): Promise<{ ok: boolean; message?: string }> =>
    window.electronAPI.refreshLineAccount(),
  onRuntime: (cb: (snapshot: LineRuntimeSnapshot) => void) =>
    window.electronAPI.onLineRuntime(cb),
};

export const lineAccountsApi = {
  list: (written?: string): Promise<LineAccountsResult> => window.electronAPI.listLineAccounts(written),
  label: (id: string, label: string): Promise<LineAccountsResult> => window.electronAPI.labelLineAccount(id, label),
  logout: (id: string, history: 'keep' | 'delete'): Promise<LineAccountsResult> => window.electronAPI.logoutLineAccount(id, history),
  setScope: (scope: string): Promise<LineAccountsResult> => window.electronAPI.setLineAccountScope(scope),
  sync: (id?: string): Promise<LineAccountsResult> => window.electronAPI.syncLineAccounts(id),
  setBot: (id: string, on: boolean): Promise<LineAccountsResult> => window.electronAPI.setLineAccountBot(id, on),
  setRelogin: (id: string, on: boolean): Promise<LineAccountsResult> => window.electronAPI.setLineAccountRelogin(id, on),
  setPcInUse: (on: boolean): Promise<LineAccountsResult> => window.electronAPI.setLinePcInUse(on),
  loginStart: (start: LineLoginStart): Promise<LineLoginResult> => window.electronAPI.startLineLogin(start),
  loginPoll: (session: string): Promise<LineLoginResult> => window.electronAPI.pollLineLogin(session),
  loginCancel: (session: string): Promise<{ ok: boolean }> => window.electronAPI.cancelLineLogin(session),
};

export const socketBotApi = {
  getSettings: (platform: SocketBotPlatform): Promise<SocketBotSettingsSnapshot | null> =>
    window.electronAPI.getSocketBotSettings(platform),
  updateEnabled: (platform: SocketBotPlatform, enabled: boolean): Promise<SocketBotActionResult> =>
    window.electronAPI.updateSocketBotEnabled(platform, enabled),
  updateSecrets: (platform: SocketBotPlatform, secrets: Record<string, string>): Promise<SocketBotActionResult> =>
    window.electronAPI.updateSocketBotSecrets(platform, secrets),
  updateLlmDirect: (platform: SocketBotPlatform, config: BotLlmDirectConfig): Promise<SocketBotActionResult> =>
    window.electronAPI.updateSocketBotLlmDirect(platform, config),
  generatePairingCode: (platform: SocketBotPlatform): Promise<SocketBotActionResult> =>
    window.electronAPI.generateSocketBotPairingCode(platform),
  revokePairingCode: (platform: SocketBotPlatform, code: string): Promise<SocketBotActionResult> =>
    window.electronAPI.revokeSocketBotPairingCode(platform, code),
  unpairUser: (platform: SocketBotPlatform, userId: string): Promise<SocketBotActionResult> =>
    window.electronAPI.unpairSocketBotUser(platform, userId),
  onRuntime: (cb: (snapshot: SocketBotRuntimeSnapshot) => void) =>
    window.electronAPI.onSocketBotRuntime(cb),
};

export const peopleApi = {
  save: (id: string | null, patch: PersonPatch): Promise<PersonSaveResult> => window.electronAPI.savePerson(id, patch),
  remove: (id: string): Promise<YobiApiSnapshot> => window.electronAPI.removePerson(id),
  directory: (): Promise<PersonDirectoryEntry[]> => window.electronAPI.listPeopleConversations(),
  read: (person: string, conversation: string): Promise<PersonConversationDoc | null> =>
    window.electronAPI.readPersonConversation(person, conversation),
  copy: (person: string, conversation: string): Promise<string | null> => window.electronAPI.copyPersonConversation(person, conversation),
};

export const yobiApi = {
  getSettings: (): Promise<YobiApiSnapshot> => window.electronAPI.getYobiApiSettings(),
  updateEnabled: (enabled: boolean): Promise<YobiApiActionResult> => window.electronAPI.updateYobiApiEnabled(enabled),
  updateServer: (patch: YobiApiServerPatch): Promise<YobiApiActionResult> => window.electronAPI.updateYobiApiServer(patch),
  updateModel: (targetUrl: string): Promise<YobiApiActionResult> => window.electronAPI.updateYobiApiModel(targetUrl),
  createKey: (name: string): Promise<YobiApiKeyResult> => window.electronAPI.createYobiApiKey(name),
  renameYobiApiKey: (id: string, name: string): Promise<YobiApiSnapshot> => window.electronAPI.renameYobiApiKey(id, name),
  grantFlow: (id: string, flowId: string, granted: boolean): Promise<YobiApiSnapshot> => window.electronAPI.setYobiApiKeyFlow(id, flowId, granted),
  removeKey: (id: string): Promise<YobiApiSnapshot> => window.electronAPI.removeYobiApiKey(id),
  connectYobiPhone: (request: YobiConnectRequest = {}): Promise<YobiConnectResult> => window.electronAPI.connectYobiPhone(request),
  endYobiPairing: (id?: string): Promise<YobiApiSnapshot> => window.electronAPI.endYobiPairing(id),
  allowYobiJoin: (id: string, as: YobiJoinAs): Promise<YobiJoinResult> => window.electronAPI.allowYobiJoin(id, as),
  setYobiLogin: (login: { name: string; password: string } | null, person?: string): Promise<YobiLoginResult> => window.electronAPI.setYobiLogin(login, person),
  dropYobiJoin: (id?: string): Promise<YobiApiSnapshot> => window.electronAPI.dropYobiJoin(id),
  onChanged: (cb: (snapshot: YobiApiSnapshot) => void) => window.electronAPI.onYobiApiChanged(cb),
};

export const dataKeyApi = {
  getStatus: (name: string): Promise<DataKeyStatus> => window.electronAPI.getDataKeyStatus(name),
  update: (name: string, value: string): Promise<{ ok: boolean }> => window.electronAPI.updateDataKey(name, value),
};

export const calendarApi = {
  list: (): Promise<CalendarSummary[]> => window.electronAPI.listCalendars(),
  save: (request: CalendarSaveRequest): Promise<CalendarSaveResult> => window.electronAPI.saveCalendar(request),
  remove: (id: string): Promise<CalendarSummary[]> => window.electronAPI.removeCalendar(id),
  test: (request: CalendarTestRequest): Promise<CalendarTestResult> => window.electronAPI.testCalendar(request),
  listCalDav: (): Promise<CalDavSnapshot> => window.electronAPI.listCalDav(),
  saveCalDav: (input: CalDavAccountInput): Promise<CalDavSaveResult> => window.electronAPI.saveCalDav(input),
  removeCalDav: (id: string): Promise<CalDavSnapshot> => window.electronAPI.removeCalDav(id),
  refreshCalDav: (id: string): Promise<CalDavRefreshResult> => window.electronAPI.refreshCalDav(id),
};

export const emailApi = {
  getSettings: (): Promise<EmailSettingsSnapshot> => window.electronAPI.getEmailSettings(),
  saveAccount: (input: MailAccountInput): Promise<MailAccountSaveResult> => window.electronAPI.updateEmailCredentials(input),
  removeAccount: (id: string): Promise<EmailSettingsSnapshot> => window.electronAPI.removeMailAccount(id),
  setDefault: (id: string): Promise<EmailSettingsSnapshot> => window.electronAPI.setDefaultMailAccount(id),
  signInMicrosoft: (id?: string): Promise<MailAccountSaveResult> => window.electronAPI.signInMicrosoftMail(id),
  cancelMicrosoft: (): Promise<void> => window.electronAPI.cancelMicrosoftMail(),
};

export const byokApi = {
  getSettings: (): Promise<ByokSettingsSnapshot> => window.electronAPI.getByokSettings(),
  onChanged: (cb: () => void): (() => void) => window.electronAPI.onByokChanged(cb),
  saveInstance: (req: ByokInstanceSaveRequest): Promise<{ ok: boolean; snapshot: ByokSettingsSnapshot }> =>
    window.electronAPI.saveByokInstance(req),
  deleteInstance: (id: string): Promise<{ ok: boolean; snapshot: ByokSettingsSnapshot }> =>
    window.electronAPI.deleteByokInstance(id),
  listModels: (req: ByokConnectionProbe): Promise<ByokModelsResult> => window.electronAPI.listByokModels(req),
  testInstance: (req: ByokConnectionProbe): Promise<ByokTestResult> => window.electronAPI.testByokInstance(req),
  testKeys: (ids?: string[]): Promise<ByokKeyTestResult[]> => window.electronAPI.testByokKeys(ids),
  saveGroup: (req: ByokGroupSaveRequest): Promise<{ ok: boolean; snapshot: ByokSettingsSnapshot }> =>
    window.electronAPI.saveByokGroup(req),
  deleteGroup: (id: string): Promise<{ ok: boolean; snapshot: ByokSettingsSnapshot }> =>
    window.electronAPI.deleteByokGroup(id),
};

export const mcpApi = {
  list: (): Promise<McpServerView[]> => window.electronAPI.getMcpServers(),
  save: (req: McpServerSaveRequest): Promise<McpServerActionResult> => window.electronAPI.saveMcpServer(req),
  remove: (id: string): Promise<McpServerActionResult> => window.electronAPI.deleteMcpServer(id),
  connect: (id: string): Promise<McpServerActionResult> => window.electronAPI.connectMcpServer(id),
  disconnect: (id: string): Promise<McpServerActionResult> => window.electronAPI.disconnectMcpServer(id),
  askBeforeWrites: (id: string): Promise<McpServerActionResult> => window.electronAPI.askBeforeMcpWrites(id),
  setBuiltin: (id: string, enabled: boolean): Promise<McpServerActionResult> =>
    window.electronAPI.setBuiltinConnectorEnabled(id, enabled),
  onServerStatus: (cb: (servers: McpServerView[]) => void): (() => void) => window.electronAPI.onMcpServerStatus(cb),
  flowTools: (req: McpFlowToolsRequest): Promise<McpFlowToolsResult> => window.electronAPI.getMcpFlowTools(req),
};

export const accountApi = {
  getStatuses: (): Promise<AccountStatus[]> => window.electronAPI.getAccountStatuses(),
  openLogin: (provider: AuthProvider): Promise<boolean> => window.electronAPI.openAccountLogin(provider),
  logout: (provider: AuthProvider): Promise<boolean> => window.electronAPI.logoutAccount(provider),
  clearData: (provider: Provider): Promise<boolean> => window.electronAPI.clearProviderData(provider),
  onStatusChanged: (cb: (status: AccountStatus) => void) => window.electronAPI.onAccountStatusChanged(cb),
};

export const siteAccountApi = {
  getStatuses: (): Promise<SiteAccountStatus[]> => window.electronAPI.getSiteAccountStatuses(),
  openLogin: (site: SiteAccount): Promise<boolean> => window.electronAPI.openSiteAccountLogin(site),
  logout: (site: SiteAccount): Promise<boolean> => window.electronAPI.logoutSiteAccount(site),
  onStatusChanged: (cb: (status: SiteAccountStatus) => void) => window.electronAPI.onSiteAccountStatusChanged(cb),
};

export const netflixBrowserApi = {
  list: (): Promise<NetflixBrowserList> => window.electronAPI.listNetflixBrowsers(),
  set: (value: string): Promise<boolean> => window.electronAPI.setNetflixBrowser(value),
  pick: (): Promise<NetflixBrowserPick> => window.electronAPI.pickNetflixBrowser(),
  switchProfile: (): Promise<boolean> => window.electronAPI.switchNetflixProfile(),
};

export const skillsApi = {
  list: (): Promise<AgentSkillView[]> => window.electronAPI.listSkills(),
  restoreBundled: (change: BundledSkillChange): Promise<SkillSaveResult> => window.electronAPI.restoreBundledSkill(change),
  setEnabled: (name: string, enabled: boolean): Promise<AgentSkillView[]> => window.electronAPI.setSkillEnabled(name, enabled),
  pickImport: (kind: 'folder' | 'file'): Promise<SkillImportResult | null> => window.electronAPI.pickSkillImport(kind),
  inspect: (source: Exclude<SkillImportSource, { kind: 'path' }>): Promise<SkillImportResult> => window.electronAPI.inspectSkillImport(source),
  install: (previewId: string, keys: string[]): Promise<SkillInstallResult> => window.electronAPI.installSkills(previewId, keys),
  discard: (previewId: string): Promise<void> => window.electronAPI.discardSkillImport(previewId),
  read: (name: string): Promise<SkillFilesView | null> => window.electronAPI.readSkill(name),
  save: (name: string, files: SkillTextFiles): Promise<SkillSaveResult> => window.electronAPI.saveSkill(name, files),
  create: (files: SkillTextFiles): Promise<SkillSaveResult> => window.electronAPI.createSkill(files),
  remove: (name: string): Promise<AgentSkillView[]> => window.electronAPI.deleteSkill(name),
  exportZip: (name: string): Promise<boolean> => window.electronAPI.exportSkill(name),
  openFolder: (name?: string): Promise<boolean> => window.electronAPI.openSkillFolder(name),
  onChanged: (cb: (skills: AgentSkillView[]) => void) => window.electronAPI.onSkillsChanged(cb),
  draft: (request: SkillDraftRequest): Promise<SkillDraftResult> => window.electronAPI.draftSkill(request),
  onDraftProgress: (cb: (progress: SkillDraftProgress) => void) => window.electronAPI.onSkillDraftProgress(cb),
  tryOut: (request: SkillTryRequest): Promise<SkillTryResult> => window.electronAPI.trySkill(request),
  test: (request: SkillTestRequest): Promise<SkillTestResult> => window.electronAPI.testSkill(request),
  cancelDraft: (): Promise<void> => window.electronAPI.cancelSkillDraft(),
  draftModel: (): Promise<string> => window.electronAPI.getSkillDraftModel(),
  checkUpdates: (): Promise<AgentSkillView[]> => window.electronAPI.checkSkillUpdates(),
  agentAccess: (request: AccessRequest): Promise<AgentAccessView> => window.electronAPI.agentAccess(request),
  trustedCommands: (): Promise<TrustedCommand[]> => window.electronAPI.listTrustedCommands(),
  removeTrustedCommand: (entry: Pick<TrustedCommand, 'program' | 'verb'>): Promise<TrustedCommand[]> => window.electronAPI.removeTrustedCommand(entry),
  clearTrustedCommands: (): Promise<TrustedCommand[]> => window.electronAPI.clearTrustedCommands(),
  onTrustedCommandsChanged: (cb: (list: TrustedCommand[]) => void) => window.electronAPI.onTrustedCommandsChanged(cb),
};

export const userMemoryApi = {
  get: (): Promise<UserMemorySnapshot> => window.electronAPI.getUserMemory(),
  setEnabled: (enabled: boolean): Promise<UserMemorySnapshot> => window.electronAPI.setUserMemoryEnabled(enabled),
  add: (text: string): Promise<MemoryEditResult> => window.electronAPI.addUserMemory(text),
  update: (id: string, text: string, shown: string): Promise<MemoryEditResult> => window.electronAPI.updateUserMemory(id, text, shown),
  remove: (id: string, shown: string): Promise<MemoryEditResult> => window.electronAPI.deleteUserMemory(id, shown),
  clear: (): Promise<UserMemorySnapshot> => window.electronAPI.clearUserMemory(),
  undo: (note: MemoryNote): Promise<{ ok: boolean; snapshot: UserMemorySnapshot }> => window.electronAPI.undoUserMemoryNote(note),
  setBotSelf: (change: BotSelfChange): Promise<UserMemorySnapshot> => window.electronAPI.setUserMemoryBotSelf(change),
  onChanged: (cb: (snapshot: UserMemorySnapshot) => void) => window.electronAPI.onUserMemoryChanged(cb),
  getCurateModel: (): Promise<string> => window.electronAPI.getMemoryCurateModel(),
  proposeCuration: (request: MemoryCurateProposeRequest): Promise<MemoryCurateProposeResult> =>
    window.electronAPI.proposeMemoryCuration(request),
  cancelCuration: (): Promise<boolean> => window.electronAPI.cancelMemoryCuration(),
  applyCuration: (proposalId: string, picks: MemoryCuratePick[]): Promise<MemoryCurateApplyResult> =>
    window.electronAPI.applyMemoryCuration(proposalId, picks),
  undoCuration: (): Promise<{ ok: boolean }> => window.electronAPI.undoMemoryCuration(),
  exportFile: (): Promise<MemoryExportFileResult> => window.electronAPI.exportUserMemoryFile(),
  importFile: (): Promise<MemoryImportResult> => window.electronAPI.importUserMemoryFile(),
};

export const writingToolsApi = {
  getModel: (): Promise<string> => window.electronAPI.getWritingToolsModel(),
  run: (request: WritingToolsRequest): Promise<WritingToolsResult> => window.electronAPI.runWritingTools(request),
  cancel: (id: string): Promise<boolean> => window.electronAPI.cancelWritingTools(id),
  onProgress: (cb: (progress: WritingToolsProgress) => void) => window.electronAPI.onWritingToolsProgress(cb),
};

export const aiNameApi = {
  suggest: (request: AiNameRequest): Promise<AiNameResult> => window.electronAPI.suggestAiName(request),
  cancel: (id: string): Promise<boolean> => window.electronAPI.cancelAiName(id),
};

export const flowAssistApi = {
  edit: (request: FlowAssistEditRequest): Promise<FlowAssistEditResult> => window.electronAPI.assistFlowEdit(request),
  explain: (request: FlowAssistExplainRequest): Promise<FlowAssistExplainResult> => window.electronAPI.assistFlowExplain(request),
  names: (request: FlowAssistNamesRequest): Promise<FlowAssistNamesResult> => window.electronAPI.assistFlowNames(request),
  keys: (request: FlowAssistKeysRequest): Promise<FlowAssistKeysResult> => window.electronAPI.assistFlowKeys(request),
  cancel: (id: string): Promise<boolean> => window.electronAPI.cancelFlowAssist(id),
};

export const docAssistantApi = {
  run: (request: DocAssistantRequest): Promise<DocAssistantResult> => window.electronAPI.runDocAssistant(request),
  cancel: (id: string): Promise<boolean> => window.electronAPI.cancelDocAssistant(id),
  onProgress: (cb: (progress: DocAssistantProgress) => void) => window.electronAPI.onDocAssistantProgress(cb),
};

export const translateApi = {
  run: (request: TranslateRequest): Promise<TranslateResult> => window.electronAPI.runTranslate(request),
  cancel: (id: string): Promise<boolean> => window.electronAPI.cancelTranslate(id),
  onProgress: (cb: (progress: TranslateProgress) => void) => window.electronAPI.onTranslateProgress(cb),
  translateConversation: (request: ConversationTranslateRequest): Promise<ConversationTranslateResult> =>
    window.electronAPI.translateConversation(request),
  cancelConversation: (id: string): Promise<boolean> => window.electronAPI.cancelTranslateConversation(id),
  onConversationProgress: (cb: (progress: ConversationTranslateProgress) => void) =>
    window.electronAPI.onTranslateConversationProgress(cb),
  setTurnTranslation: (request: TurnTranslationRequest): Promise<TurnTranslationResult> =>
    window.electronAPI.setTurnTranslation(request),
};

export const geminiModelApi = {
  get: (): Promise<GeminiModelState> => window.electronAPI.getGeminiModels(),
  set: (patch: Partial<GeminiModelChoice>): Promise<GeminiModelState> => window.electronAPI.setGeminiModel(patch),
  refresh: (): Promise<GeminiModelState> => window.electronAPI.refreshGeminiModels(),
  onChanged: (cb: (state: GeminiModelState) => void) => window.electronAPI.onGeminiModelsChanged(cb),
};

export const claudeModelApi = {
  get: (): Promise<ClaudeModelState> => window.electronAPI.getClaudeModels(),
  set: (patch: Partial<ClaudeModelChoice>): Promise<ClaudeModelState> => window.electronAPI.setClaudeModel(patch),
  refresh: (): Promise<ClaudeModelState> => window.electronAPI.refreshClaudeModels(),
  onChanged: (cb: (state: ClaudeModelState) => void) => window.electronAPI.onClaudeModelsChanged(cb),
};

export const perplexityModelApi = {
  get: (): Promise<PerplexityModelState> => window.electronAPI.getPerplexityModels(),
  set: (patch: Partial<PerplexityModelChoice>): Promise<PerplexityModelState> => window.electronAPI.setPerplexityModel(patch),
  refresh: (): Promise<PerplexityModelState> => window.electronAPI.refreshPerplexityModels(),
  onChanged: (cb: (state: PerplexityModelState) => void) => window.electronAPI.onPerplexityModelsChanged(cb),
};

export const chatgptModelApi = {
  get: (): Promise<ChatgptModelState> => window.electronAPI.getChatgptModels(),
  set: (patch: Partial<ChatgptModelChoice>): Promise<ChatgptModelState> => window.electronAPI.setChatgptModel(patch),
  refresh: (): Promise<ChatgptModelState> => window.electronAPI.refreshChatgptModels(),
  onChanged: (cb: (state: ChatgptModelState) => void) => window.electronAPI.onChatgptModelsChanged(cb),
};

export const secretApi = {
  getHealth: (): Promise<SecretHealth> => window.electronAPI.getSecretHealth(),
  deleteBroken: (target: SecretTarget): Promise<{ ok: boolean }> => window.electronAPI.deleteBrokenSecret(target),
  onChanged: (cb: (health: SecretHealth) => void) => window.electronAPI.onSecretHealthChanged(cb),
};

export const promptApi = {
  triggerWithOptions: (options: PromptTriggerOptions): Promise<string | null> =>
    window.electronAPI.triggerPromptWithOptions(options),
  stop: (sendId: string): Promise<boolean> => window.electronAPI.stopChatSend(sendId),
};

export const shellApi = {
  info: (conversationPath?: string): Promise<ShellInfo> => window.electronAPI.getShellInfo(conversationPath),
  run: (request: ShellRunRequest): Promise<ShellRunReply> => window.electronAPI.runShellCommand(request),
  stop: (sendId: string): Promise<boolean> => window.electronAPI.stopShellCommand(sendId),
  onOutput: (cb: (event: ShellOutputEvent) => void) => window.electronAPI.onShellOutput(cb),
};

export const composerEditorApi = {
  open: (text: string, kind?: 'code'): Promise<string | null> => window.electronAPI.openComposerEditor(text, kind),
  finish: (id: string): Promise<string | null> => window.electronAPI.finishComposerEditor(id),
  onEvent: (cb: (event: ComposerEditorEventPayload) => void) => window.electronAPI.onComposerEditorEvent(cb),
  getSettings: (): Promise<ExternalEditorSettings> => window.electronAPI.getExternalEditorSettings(),
  setSettings: (update: { choice: string; command: string }): Promise<ExternalEditorSettings> =>
    window.electronAPI.setExternalEditorSettings(update),
};

export const clipboardApi = {
  copyText: (text: string): Promise<boolean> => window.electronAPI.copyTextToClipboard(text),
  openExternalUrl: (url: string): Promise<boolean> => window.electronAPI.openExternalUrl(url),
};

export const updateApi = {
  checkForUpdates: (): Promise<boolean> => window.electronAPI.checkForUpdates(),
  installUpdate: (): Promise<boolean> => window.electronAPI.installUpdate(),
  getUpdateSource: (): Promise<UpdateSource> => window.electronAPI.getUpdateSource(),
  onUpdateAvailable: (cb: (payload: UpdateAvailablePayload) => void) => window.electronAPI.onUpdateAvailable(cb),
  onUpdateDownloaded: (cb: (payload: UpdateAvailablePayload) => void) => window.electronAPI.onUpdateDownloaded(cb),
  onUpdateNotAvailable: (cb: () => void) => window.electronAPI.onUpdateNotAvailable(cb),
  onUpdateError: (cb: () => void) => window.electronAPI.onUpdateError(cb),
  openExternal: (url: string): Promise<boolean> => window.electronAPI.openExternalUrl(url),
};

export const shareApi = {
  getSettings: (): Promise<ShareSettings> => window.electronAPI.getShareSettings(),
  updateSettings: (patch: Partial<ShareSettings>): Promise<ShareSettings> =>
    window.electronAPI.updateShareSettings(patch),
  createLink: (request: ShareLinkRequest): Promise<ShareLinkResult> =>
    window.electronAPI.shareCreateLink(request),
  revokeLink: (deleteUrl: string): Promise<ShareLinkResult> =>
    window.electronAPI.shareRevokeLink(deleteUrl),
};

export const systemApi = {
  captureMarkdownDocument: (request: MarkdownCaptureRequest) =>
    window.electronAPI.captureMarkdownDocument(request),
  showWorker: (): void => window.electronAPI.showWorker(),
  openSiteVerification: (site: string): void => window.electronAPI.openSiteVerification(site),
  openConfigDir: (): Promise<boolean> => window.electronAPI.openConfigDir(),
  openLogDir: (): Promise<boolean> => window.electronAPI.openLogDir(),
  getLogHistory: (request: LogHistoryRequest): Promise<LogHistoryResult> => window.electronAPI.getLogHistory(request),
  selectPath: (request?: SelectPathRequest): Promise<SelectPathResult | null> =>
    window.electronAPI.selectPath(request),
  getPathForFile: (file: File): string => window.electronAPI.getPathForFile(file),
};

export const attachmentApi = {
  stashBytes: (request: AttachmentStashRequest): Promise<StashedAttachment> =>
    window.electronAPI.stashAttachmentBytes(request),
  fromClipboard: (): Promise<StashedAttachment | null> => window.electronAPI.attachmentFromClipboard(),
  left: (paths: string[]): Promise<Pick<StashedAttachment, 'path' | 'size'>[]> => window.electronAPI.attachmentsLeft(paths),
  pastePaths: (): Promise<string[]> => window.electronAPI.clipboardPastePaths(),
  takeRegionCapture: (): Promise<StashedAttachment | null> => window.electronAPI.takeRegionCapture(),
  onRegionCaptureReady: (cb: () => void): (() => void) => window.electronAPI.onRegionCaptureReady(cb),
};

export const backupApi = {
  getCategories: (): Promise<BackupCategoryInfo[]> => window.electronAPI.backupGetCategories(),
  export: (categories: BackupCategoryId[], namePrefix?: string): Promise<BackupExportResult> =>
    window.electronAPI.backupExport(categories, namePrefix),
  inspect: (zipPath: string): Promise<BackupInspectResult> => window.electronAPI.backupInspect(zipPath),
  import: (zipPath: string, categories: BackupCategoryId[]): Promise<BackupImportResult> =>
    window.electronAPI.backupImport(zipPath, categories),
  restorePoints: (): Promise<RestorePointInfo[]> => window.electronAPI.restorePointList(),
  putBack: (id: string): Promise<BackupImportResult> => window.electronAPI.restorePointApply(id),
  deleteRestorePoint: (id: string): Promise<boolean> => window.electronAPI.restorePointDelete(id),
  onRestorePointsChanged: (cb: (points: RestorePointInfo[]) => void): (() => void) =>
    window.electronAPI.onRestorePointsChanged(cb),
};

export const windowApi = {
  isMaximized: (): Promise<boolean> => window.electronAPI.isWindowMaximized(),
  onMaximizedChanged: (cb: (maximized: boolean) => void) => window.electronAPI.onWindowMaximizedChanged(cb),
  onTrackpadGesture: (cb: (event: TrackpadGestureEvent) => void) => window.electronAPI.onTrackpadGesture(cb),
  respondCloseDialog: (action: 'quit' | 'hide', remember: boolean): void =>
    window.electronAPI.respondCloseDialog(action, remember),
  respondAgentConfirm: (id: string, choice: AgentConfirmChoice, answer?: FormAnswer): Promise<ConfirmReply> =>
    window.electronAPI.respondAgentConfirm(id, choice, answer),
  previewAgentConfirm: (id: string, answer: FormAnswer): Promise<FormPreviewReply> =>
    window.electronAPI.previewAgentConfirm(id, answer),
};

export const widgetApi = {
  read: (query: WidgetQuery): Promise<WidgetReply> => window.electronAPI.readWidget(query),
};

export const ipcEvents = {
  onLog: (cb: (msg: string) => void) => window.electronAPI.onLog(cb),
  onStatus: (cb: (status: string) => void) => window.electronAPI.onStatus(cb),
  onQueueUpdate: (cb: (state: QueueState) => void) => window.electronAPI.onQueueUpdate(cb),
  onOutputFilesChanged: (cb: () => void) => window.electronAPI.onOutputFilesChanged(cb),
  onConversationMoved: (cb: (event: ConversationMovedEvent) => void) => window.electronAPI.onConversationMoved(cb),
  onChatTurn: (cb: (event: ChatTurnEvent) => void) => window.electronAPI.onChatTurn(cb),
  getChatRuns: () => window.electronAPI.getChatRuns(),
  onChatRuns: (cb: (runs: ChatRun[]) => void) => window.electronAPI.onChatRuns(cb),
  onUiNotification: (cb: (payload: UiNotificationPayload) => void) =>
    window.electronAPI.onUiNotification(cb),
  onNavigateSettings: (cb: (category?: string) => void) => window.electronAPI.onNavigateSettings(cb),
  onShowCloseDialog: (cb: () => void) => window.electronAPI.onShowCloseDialog(cb),
  onAgentConfirm: (cb: (payload: AgentConfirmPayload) => void) => window.electronAPI.onAgentConfirm(cb),
  onAgentConfirmDismiss: (cb: (id: string, answered: boolean) => void) => window.electronAPI.onAgentConfirmDismiss(cb),
  onFlowCreated: (cb: (flow: FlowDefinition) => void) => window.electronAPI.onFlowCreated(cb),
  onFlowUpdated: (cb: (flow: FlowDefinition) => void) => window.electronAPI.onFlowUpdated(cb),
  onFlowRemoved: (cb: (flowId: string) => void) => window.electronAPI.onFlowRemoved(cb),
  onFlowsChanged: (cb: () => void) => window.electronAPI.onFlowsChanged(cb),
  onNotifyOnCompleteChanged: (cb: (enabled: boolean) => void) =>
    window.electronAPI.onNotifyOnCompleteChanged(cb),
  onNotifyRefusedChanged: (cb: (refused: boolean) => void) =>
    window.electronAPI.onNotifyRefusedChanged(cb),
  onLaunchAtStartupChanged: (cb: (enabled: boolean) => void) =>
    window.electronAPI.onLaunchAtStartupChanged(cb),
  onCloseToTrayChanged: (cb: (enabled: boolean) => void) =>
    window.electronAPI.onCloseToTrayChanged(cb),
  onMetricsChanged: (cb: (snapshot: MetricsSnapshot) => void) =>
    window.electronAPI.onMetricsChanged(cb),
  onFlowMetricsChanged: (cb: (snapshot: FlowMetricsSnapshot) => void) =>
    window.electronAPI.onFlowMetricsChanged(cb),
  onTempChatModeChanged: (cb: (enabled: boolean) => void) =>
    window.electronAPI.onTempChatModeChanged(cb),
  onTempChatResult: (cb: (payload: TempChatResult) => void) =>
    window.electronAPI.onTempChatResult(cb),
  onFlowExecutionLog: (cb: (log: FlowExecutionLog) => void) =>
    window.electronAPI.onFlowExecutionLog(cb),
  onFlowExecutionStarted: (cb: (event: FlowExecutionEvent) => void) =>
    window.electronAPI.onFlowExecutionStarted(cb),
  onFlowExecutionEnded: (cb: (event: FlowExecutionEvent) => void) =>
    window.electronAPI.onFlowExecutionEnded(cb),
};

export const flowApi = {
  getAll: (): Promise<FlowDefinition[]> => window.electronAPI.getFlows(),
  previewSchedule: (trigger: TriggerConfig): Promise<SchedulePreview> => window.electronAPI.previewSchedule(trigger),
  save: (flow: FlowDefinition, source?: FlowSaveSource, reviewed?: boolean): Promise<FlowSaveReply> =>
    reviewed ? window.electronAPI.saveFlow(flow, source, true) : window.electronAPI.saveFlow(flow, source),
  listVersions: (flowId: string): Promise<FlowVersionList> => window.electronAPI.listFlowVersions(flowId),
  restoreVersion: (flowId: string, vid: string): Promise<FlowVersionRestoreResult> =>
    window.electronAPI.restoreFlowVersion(flowId, vid),
  deleteVersion: (flowId: string, vid: string): Promise<boolean> => window.electronAPI.deleteFlowVersion(flowId, vid),
  clearVersions: (flowId: string): Promise<boolean> => window.electronAPI.clearFlowVersions(flowId),
  deleteFlow: (flowId: string): Promise<boolean> => window.electronAPI.deleteFlow(flowId),
  deleteFlows: (flowIds: string[]): Promise<boolean> => window.electronAPI.deleteFlows(flowIds),
  setFlowsEnabled: (flowIds: string[], enabled: boolean): Promise<FlowDefinition[]> =>
    window.electronAPI.setFlowsEnabled(flowIds, enabled),
  duplicateFlow: (flowId: string): Promise<FlowDefinition | null> => window.electronAPI.duplicateFlow(flowId),
  reorderFlows: (orderedIds: string[]): Promise<FlowDefinition[]> =>
    window.electronAPI.reorderFlows(orderedIds),
  execute: (flowId: string): Promise<FlowExecutionResult> => window.electronAPI.executeFlow(flowId),
  runChatCommand: (flowId: string, command: string, input: string, conversationPath?: string, progressId?: string, modelUrl?: string, attachments?: string[]): Promise<ChatCommandResult> =>
    window.electronAPI.runChatCommand(flowId, command, input, conversationPath, progressId, modelUrl, attachments),
  onChatCommandProgress: (cb: (payload: { progressId: string; progress: StepProgress }) => void) =>
    window.electronAPI.onChatCommandProgress(cb),
  abort: (flowId: string): Promise<boolean> => window.electronAPI.abortFlow(flowId),
  stopChatCommand: (progressId: string): Promise<boolean> => window.electronAPI.stopChatCommand(progressId),
  build: (request: FlowBuildRequestPayload): Promise<FlowBuildOutcome> => window.electronAPI.generateFlow(request),
  onBuildProgress: (cb: (payload: FlowBuildPayload) => void): (() => void) =>
    window.electronAPI.onFlowBuildProgress(cb),
  getAiUrl: (): Promise<string> => window.electronAPI.getFlowAiUrl(),
  setupBlockers: (skills: SkillType[]): Promise<FlowBuildBlocker[]> => window.electronAPI.getFlowSetupBlockers(skills),
  exportFlow: (flow: FlowDefinition): Promise<boolean> => window.electronAPI.exportFlow(flow),
  exportFlowResult: (content: string, defaultFileName: string): Promise<boolean> =>
    window.electronAPI.exportFlowResult(content, defaultFileName),
};


export const agentApi = {
  run: (goal: string, targetUrl: string, runId: string, conversationPath?: string, attachments?: string[], mcpServerIds?: string[], web?: boolean, knowledgeOnly?: boolean, knowledgeFiles?: KnowledgeFileScope): Promise<AgentCommandResult> =>
    window.electronAPI.runAgentCommand(goal, targetUrl, runId, conversationPath, attachments, mcpServerIds, web, knowledgeOnly, knowledgeFiles),
  setConversationConnectors: (filePath: string, serverIds: string[], web?: boolean, agent?: boolean, knowledgeOnly?: boolean, knowledgeFiles?: KnowledgeFileScope): Promise<boolean> =>
    window.electronAPI.setConversationConnectors(filePath, serverIds, web, agent, knowledgeOnly, knowledgeFiles),
  resume: (runId: string, answer?: string, providerUrl?: string, attachments?: string[]): Promise<AgentCommandResult> =>
    window.electronAPI.resumeAgentRun(runId, answer, providerUrl, attachments),
  cancel: (runId: string, takeBack?: boolean): Promise<boolean> => window.electronAPI.cancelAgentRun(runId, takeBack),
  note: (runId: string, text: string): Promise<boolean> => window.electronAPI.noteAgentRun(runId, text),
  listResumable: (): Promise<AgentRunSummary[]> => window.electronAPI.listResumableAgentRuns(),
  getRun: (runId: string): Promise<AgentRunState | null> => window.electronAPI.getAgentRun(runId),
  discard: (runId: string): Promise<boolean> => window.electronAPI.discardAgentRun(runId),
  onTrace: (cb: (payload: AgentTracePayload) => void): (() => void) => window.electronAPI.onAgentTrace(cb),
};

export const rssApi = {
  hasCheckpoint: (stepId: string): Promise<boolean> => window.electronAPI.rssHasCheckpoint(stepId),
  clearCheckpoint: (stepId: string): Promise<boolean> => window.electronAPI.rssClearCheckpoint(stepId),
  discoverFeed: (siteUrl: string): Promise<FeedDiscoveryResult> => window.electronAPI.rssDiscoverFeed(siteUrl),
  previewFeed: (request: FeedPreviewRequest): Promise<FeedPreviewResult> => window.electronAPI.rssPreviewFeed(request),
  cancelPreview: (slot: string): Promise<boolean> => window.electronAPI.rssCancelPreview(slot),
  analyzeKinds: (request: FeedKindsRequest): Promise<FeedKindsResult> => window.electronAPI.rssAnalyzeKinds(request),
  trySkip: (request: FeedSkipTryRequest): Promise<FeedSkipTryResult> => window.electronAPI.rssTrySkip(request),
  cancelSkipSetup: (slot: string): Promise<boolean> => window.electronAPI.rssCancelSkipSetup(slot),
  skippedList: (stepId: string): Promise<SkippedArticle[]> => window.electronAPI.rssSkippedList(stepId),
};

export const scraperApi = {
  hasCheckpoint: (stepId: string): Promise<boolean> => window.electronAPI.scraperHasCheckpoint(stepId),
  clearCheckpoint: (stepId: string): Promise<boolean> => window.electronAPI.scraperClearCheckpoint(stepId),
  pickSelector: (args: ScraperPickRequest): Promise<ScraperPickResult | null> =>
    window.electronAPI.scraperPickSelector(args),
};

export const ytSubsApi = {
  hasCheckpoint: (stepId: string): Promise<boolean> => window.electronAPI.ytSubsHasCheckpoint(stepId),
  clearCheckpoint: (stepId: string): Promise<boolean> => window.electronAPI.ytSubsClearCheckpoint(stepId),
};

export const xPostsApi = {
  hasCheckpoint: (stepId: string): Promise<boolean> => window.electronAPI.xPostsHasCheckpoint(stepId),
  clearCheckpoint: (stepId: string): Promise<boolean> => window.electronAPI.xPostsClearCheckpoint(stepId),
};

export const lineReadApi = {
  hasCheckpoint: (stepId: string): Promise<boolean> => window.electronAPI.lineReadHasCheckpoint(stepId),
  clearCheckpoint: (stepId: string): Promise<boolean> => window.electronAPI.lineReadClearCheckpoint(stepId),
};

export const knowledgeApi = {
  list: (): Promise<{ bases: KnowledgeBase[]; statuses: KnowledgeStatus[] }> => window.electronAPI.kbList(),
  pickFolder: (): Promise<string | null> => window.electronAPI.kbPickFolder(),
  save: (request: KnowledgeSaveRequest): Promise<{ bases: KnowledgeBase[] } | { error: KnowledgeSaveError }> => window.electronAPI.kbSave(request),
  remove: (id: string): Promise<KnowledgeBase[]> => window.electronAPI.kbRemove(id),
  sync: (id: string): Promise<boolean> => window.electronAPI.kbSync(id),
  openCitation: (url: string): Promise<boolean> => window.electronAPI.kbOpenCitation(url),
  openFolder: (id: string): Promise<boolean> => window.electronAPI.kbOpenFolder(id),
  files: (id: string, rel?: string): Promise<{ files: KnowledgeFile[]; analysis: KnowledgeAnalysisEvent[] }> => window.electronAPI.kbFiles(id, rel),
  fileDetail: (id: string, rel: string): Promise<KnowledgeFileDetail | null> => window.electronAPI.kbFileDetail(id, rel),
  filePreview: (id: string, rel: string): Promise<KnowledgeFilePreview | null> => window.electronAPI.kbFilePreview(id, rel),
  search: (id: string, query: string): Promise<KnowledgeSearchResult | null> => window.electronAPI.kbSearch(id, query),
  pickFiles: (): Promise<string[]> => window.electronAPI.kbPickFiles(),
  importFiles: (id: string, paths: string[]): Promise<KnowledgeImportResult | null> => window.electronAPI.kbImport(id, paths),
  deleteFiles: (id: string, rels: string[]): Promise<number> => window.electronAPI.kbDeleteFiles(id, rels),
  openFile: (id: string, rel: string): Promise<boolean> => window.electronAPI.kbOpenFile(id, rel),
  revealFile: (id: string, rel: string): Promise<boolean> => window.electronAPI.kbRevealFile(id, rel),
  analyze: (id: string, rels: string[], model: string): Promise<boolean> => window.electronAPI.kbAnalyze(id, rels, model),
  cancelAnalysis: (id: string, rels: string[]): Promise<void> => window.electronAPI.kbAnalyzeCancel(id, rels),
  clearAi: (id: string, rels: string[]): Promise<number> => window.electronAPI.kbAiClear(id, rels),
  onAnalysis: (cb: (event: KnowledgeAnalysisEvent) => void): (() => void) => window.electronAPI.onKbAnalysis(cb),
  onStatus: (cb: (status: KnowledgeStatus) => void): (() => void) => window.electronAPI.onKbStatus(cb),
  onChanged: (cb: (bases: KnowledgeBase[]) => void): (() => void) => window.electronAPI.onKbChanged(cb),
};

export const pttBoardApi = {
  hasCheckpoint: (stepId: string): Promise<boolean> => window.electronAPI.pttBoardHasCheckpoint(stepId),
  clearCheckpoint: (stepId: string): Promise<boolean> => window.electronAPI.pttBoardClearCheckpoint(stepId),
  findBoards: (query: string): Promise<PttBoardChoice[]> => window.electronAPI.pttFindBoards(query),
  preview: (request: PttBoardPreviewRequest): Promise<PttBoardPreviewResult> => window.electronAPI.pttPreviewBoard(request),
  cancelPreview: (slot: string): Promise<boolean> => window.electronAPI.pttCancelPreview(slot),
};

export const pricePageApi = {
  preview: (request: PricePageRequest): Promise<PricePagePreview> => window.electronAPI.pricePagePreview(request),
  cancelPreview: (slot: string): Promise<boolean> => window.electronAPI.pricePageCancelPreview(slot),
};

