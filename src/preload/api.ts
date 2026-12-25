import type { ChatRun } from '../shared/chatRuns';
import type { AccessRequest, AgentAccessView } from '../shared/agentAccess';
import type { ConfirmReply, FormAnswer, FormPreviewReply } from '../shared/actionForm';
import type { WidgetQuery, WidgetReply } from '../shared/widgets/turnWidgets';
import { IPC } from '../shared/types';
import type {
  PersonSaveResult, YobiApiActionResult, YobiApiKeyResult, YobiApiServerPatch, YobiApiSnapshot, YobiConnectRequest, YobiConnectResult, YobiJoinAs, YobiJoinResult, YobiLoginResult,
} from '../shared/yobiApi';
import type { PersonConversationDoc, PersonDirectoryEntry, PersonPatch } from '../shared/people';
import type { GeminiModelChoice, GeminiModelState } from '../shared/geminiModels';
import type { ClaudeModelChoice, ClaudeModelState } from '../shared/claudeModels';
import type { ChatgptModelChoice, ChatgptModelState } from '../shared/chatgptModels';
import type { PerplexityModelChoice, PerplexityModelState } from '../shared/perplexityModels';
import type { MemoryEditResult, MemoryNote, BotSelfChange, UserMemorySnapshot } from '../shared/userMemory';
import type { AiNameRequest, AiNameResult } from '../shared/aiName';
import type {
  FlowAssistEditRequest, FlowAssistEditResult, FlowAssistExplainRequest, FlowAssistExplainResult, FlowAssistNamesRequest, FlowAssistNamesResult, FlowAssistKeysRequest, FlowAssistKeysResult,
} from '../shared/flowAssist';
import type {
  MemoryCurateApplyResult,
  MemoryCuratePick,
  MemoryCurateProposeRequest,
  MemoryCurateProposeResult,
} from '../shared/memoryCurate';
import type { MemoryExportFileResult, MemoryImportResult } from '../shared/memoryTransfer';
import type { AgentSkillView, BundledSkillChange, SkillImportResult, SkillImportSource, SkillInstallResult, SkillSaveResult } from '../shared/agentSkills';
import type { TrustedCommand } from '../shared/trustedCommands';
import type { LegalConsultationResult } from '../shared/legalAdvisor';
import type {
  SkillDraftProgress, SkillDraftRequest, SkillDraftResult, SkillFilesView, SkillTestRequest,
  SkillTestResult, SkillTextFiles, SkillTryRequest, SkillTryResult,
} from '../shared/skillAuthoring';
import type { WritingToolsProgress, WritingToolsRequest, WritingToolsResult } from '../shared/writingTools';
import type { PromptAuthorRequest, PromptAuthorResult } from '../shared/promptAuthor';
import type { DocAssistantProgress, DocAssistantRequest, DocAssistantResult } from '../shared/docAssistant';
import type {
  ConversationTranslateProgress, ConversationTranslateRequest, ConversationTranslateResult,
  TranslateProgress, TranslateRequest, TranslateResult, TurnTranslationRequest, TurnTranslationResult,
} from '../shared/translate';
import type { ReadingPrefs } from '../shared/readingPrefs';
import type { FlowFolder, FlowFolderDeleteResult, FlowFolderMoveResult, FlowFolderResult } from '../shared/flowFolders';
import type { FlowFolderRunStartResult, FlowFolderRunState } from '../shared/flowFolderRun';
import type {
  FlowSortApplyResult,
  FlowSortPick,
  FlowSortProposeRequest,
  FlowSortProposeResult,
  FlowSortUndoResult,
} from '../shared/flowFolderSort';
import type { YtdlToolsState } from '../shared/ytdl';
import type { ManagedToolId, ManagedToolState } from '../shared/managedTools';
import type { BotDownloadCap, DownloadsKeep } from '../shared/downloads';
import type { StoryStyle } from '../shared/storyPrompts';
import type { McpFlowToolsRequest, McpFlowToolsResult } from '../shared/mcpFlowStep';
import type { TelegramLargeUploadInput, TelegramLargeUploadResult } from '../shared/telegramUpload';
import type { ConversationHistoryList, ConversationRestoreResult } from '../shared/conversationHistory';
import type { ConversationMovedEvent, ConversationMoveResult } from '../shared/conversationMove';
import type { ConversationFolder, FolderActionResult, FolderDeleteResult } from '../shared/conversationFolders';
import type { SidebarViewPrefs } from '../shared/sidebarView';
import type { FeedDiscoveryResult, FeedPreviewRequest, FeedPreviewResult } from '../shared/feedPreview';
import type { FeedKindsRequest, FeedKindsResult, FeedSkipTryRequest, FeedSkipTryResult, SkippedArticle } from '../shared/feedSkip';
import type { PttBoardChoice, PttBoardPreviewRequest, PttBoardPreviewResult } from '../shared/pttBoard';
import type { PricePagePreview, PricePageRequest } from '../shared/pricePage';
import type { KnowledgeBase, KnowledgeFileScope } from '../shared/knowledgeBase';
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
} from '../shared/knowledgeStatus';
import type { LinkRecognitionState, LinkRecognitionTarget } from '../shared/linkRecognition';
import type {
  NotionBrowseResult,
  NotionDocStatus,
  NotionImportResult,
  NotionPullResult,
  NotionPushResult,
  NotionSearchResult,
} from '../shared/notion/notionSyncTypes';
import type { FlowSaveReply, FlowSaveSource, FlowVersionList, FlowVersionRestoreResult } from '../shared/flowVersions';
import type {
  AccountStatus, AttachmentStashRequest, AuthProvider, BackupCategoryId, BackupCategoryInfo, BackupExportResult,
  BackupImportResult, BackupInspectResult, BotBuiltinCommands, BotByokCommandInfo, BotLlmDirectConfig, ByokConnectionProbe, ByokGroupSaveRequest, ByokInstanceSaveRequest, ByokModelsResult,
  ByokKeyTestResult, ByokSettingsSnapshot, ByokTestResult, CaptureSettings, ChatCommandResult, ChatTurnEvent, HotkeyBindResult,
  ShellInfo, ShellOutputEvent, ShellRunReply, ShellRunRequest,
  QuickExportSettings, LinkAnalysisPreferences,
  FlowDefinition, FlowExecutionEvent, FlowExecutionLog, FlowExecutionResult, HiddenSources,
  ScraperPickRequest, ScraperPickResult,
  FlowBuildOutcome, FlowBuildPayload, FlowBuildRequestPayload, MarkdownCaptureRequest, MarkdownCaptureResult, MetricsSnapshot, NotifyEventPrefs, OutputFile, PromptPreferences, StartedConversation, ConversationImportResult, ConversationPinRequest, ResponseEditRequest, ResponseEditResult, PromptRewindRequest, PromptRewindResult, FailedTurnDropRequest, FailedTurnDropResult,
  SchedulePreview, ShareLinkRequest, ShareLinkResult, ShareSettings, StashedAttachment, TriggerConfig, TurnFileAction,
  SiteAccount, SiteAccountStatus, NetflixBrowserList, NetflixBrowserPick,
} from '../shared/types';
import type {
  BotAudienceSnapshot, BotPlatform, ReadingZoomCommand, RestorePointInfo, TrackpadGestureEvent, TrashedConversation, TrashResult,
  FlowBuildBlocker, SkillType,
} from '../shared/types';
import type { FlowMetricsSnapshot } from '../shared/flowMetrics';
import type { ScheduleHabit } from '../shared/flowHabits';
import type { LogHistoryRequest, LogHistoryResult } from '../shared/logLine';
import type { ConversationMenuCommandEvent, ConversationMenuTarget } from '../shared/conversationMenu';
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
} from '../shared/botPermissions';
import type { ConversationTokenStats } from '../shared/tokenEstimate';
import type { ShortcutOverride } from '../shared/shortcuts';
import type {
  PromptTriggerOptions, Provider, QueueState, EmailSettingsSnapshot, DataKeyStatus, AgentCommandResult, AgentRunState, AgentRunSummary, AgentTracePayload, AgentConfirmPayload, AgentConfirmChoice, MailAccountInput, MailAccountSaveResult,
  SelectPathRequest, SelectPathResult, SettingsSnapshot, TempChatResult, BotProviderCommand, TelegramRuntimeSnapshot,
  TelegramSettingsSnapshot, LineSettingsSnapshot, LineRuntimeSnapshot, LineCredentialsUpdate, LineChatListResult, LineSelfTargetListResult,
  LineAccountsResult, LineLoginResult, LineLoginStart,
  SocketBotPlatform, SocketBotRuntimeSnapshot, SocketBotSettingsSnapshot, SocketBotActionResult,
  McpServerView, McpServerSaveRequest, McpServerActionResult, SecretHealth, SecretTarget,
  UpdateAvailablePayload, UpdateSource, UiNotificationPayload, ComposerEditorEventPayload, ExternalEditorSettings,
  BatchCaptureFormat, BatchCaptureItem, BatchCaptureProgress, BatchCaptureResult, ZipExportResult,
} from '../shared/types';
import type { StepProgress } from '../shared/stepProgress';
import type { CalendarSaveRequest, CalendarSaveResult, CalendarSummary, CalendarTestRequest, CalendarTestResult } from '../shared/calendars';
import type { CalDavAccountInput, CalDavRefreshResult, CalDavSaveResult, CalDavSnapshot } from '../shared/calDav';

type LineImageRelay = { source: string; target: string; owner: string; name: string };

export type ElectronAPI = {
  showsUntried: boolean;
  showWorker: () => void;
  openSiteVerification: (site: string) => void;
  minimizeWindow: () => void;
  maximizeWindow: () => void;
  closeWindow: () => void;

  onLog: (cb: (msg: string) => void) => () => void;
  onStatus: (cb: (status: string) => void) => () => void;
  onQueueUpdate: (cb: (state: QueueState) => void) => () => void;
  onFileListUpdate: (cb: (files: OutputFile[]) => void) => () => void;
  onOutputFilesChanged: (cb: () => void) => () => void;
  onComposerEditorEvent: (cb: (event: ComposerEditorEventPayload) => void) => () => void;
  openComposerEditor: (text: string, kind?: 'code') => Promise<string | null>;
  finishComposerEditor: (id: string) => Promise<string | null>;
  getExternalEditorSettings: () => Promise<ExternalEditorSettings>;
  setExternalEditorSettings: (update: { choice: string; command: string }) => Promise<ExternalEditorSettings>;
  onChatTurn: (cb: (event: ChatTurnEvent) => void) => () => void;
  getChatRuns: () => Promise<ChatRun[]>;
  onChatRuns: (cb: (runs: ChatRun[]) => void) => () => void;
  getShellInfo: (conversationPath?: string) => Promise<ShellInfo>;
  runShellCommand: (request: ShellRunRequest) => Promise<ShellRunReply>;
  stopShellCommand: (sendId: string) => Promise<boolean>;
  onShellOutput: (cb: (event: ShellOutputEvent) => void) => () => void;
  onUiNotification: (cb: (payload: UiNotificationPayload) => void) => () => void;
  onTelegramRuntime: (cb: (snapshot: TelegramRuntimeSnapshot) => void) => () => void;
  onLineRuntime: (cb: (snapshot: LineRuntimeSnapshot) => void) => () => void;
  onSocketBotRuntime: (cb: (snapshot: SocketBotRuntimeSnapshot) => void) => () => void;

  getYobiApiSettings: () => Promise<YobiApiSnapshot>;
  updateYobiApiEnabled: (enabled: boolean) => Promise<YobiApiActionResult>;
  updateYobiApiServer: (patch: YobiApiServerPatch) => Promise<YobiApiActionResult>;
  updateYobiApiModel: (targetUrl: string) => Promise<YobiApiActionResult>;
  createYobiApiKey: (name: string) => Promise<YobiApiKeyResult>;
  renameYobiApiKey: (id: string, name: string) => Promise<YobiApiSnapshot>;
  setYobiApiKeyFlow: (id: string, flowId: string, granted: boolean) => Promise<YobiApiSnapshot>;
  removeYobiApiKey: (id: string) => Promise<YobiApiSnapshot>;
  connectYobiPhone: (request: YobiConnectRequest) => Promise<YobiConnectResult>;
  endYobiPairing: (id?: string) => Promise<YobiApiSnapshot>;
  allowYobiJoin: (id: string, as: YobiJoinAs) => Promise<YobiJoinResult>;
  setYobiLogin: (login: { name: string; password: string } | null, person?: string) => Promise<YobiLoginResult>;
  dropYobiJoin: (id?: string) => Promise<YobiApiSnapshot>;
  onYobiApiChanged: (cb: (snapshot: YobiApiSnapshot) => void) => () => void;
  savePerson: (id: string | null, patch: PersonPatch) => Promise<PersonSaveResult>;
  removePerson: (id: string) => Promise<YobiApiSnapshot>;
  listPeopleConversations: () => Promise<PersonDirectoryEntry[]>;
  readPersonConversation: (person: string, conversation: string) => Promise<PersonConversationDoc | null>;
  copyPersonConversation: (person: string, conversation: string) => Promise<string | null>;

  getAccountStatuses: () => Promise<AccountStatus[]>;
  openAccountLogin: (provider: AuthProvider) => Promise<boolean>;
  logoutAccount: (provider: AuthProvider) => Promise<boolean>;
  clearProviderData: (provider: Provider) => Promise<boolean>;
  onAccountStatusChanged: (cb: (status: AccountStatus) => void) => () => void;
  getSiteAccountStatuses: () => Promise<SiteAccountStatus[]>;
  openSiteAccountLogin: (site: SiteAccount) => Promise<boolean>;
  logoutSiteAccount: (site: SiteAccount) => Promise<boolean>;
  onSiteAccountStatusChanged: (cb: (status: SiteAccountStatus) => void) => () => void;
  listNetflixBrowsers: () => Promise<NetflixBrowserList>;
  setNetflixBrowser: (value: string) => Promise<boolean>;
  pickNetflixBrowser: () => Promise<NetflixBrowserPick>;
  switchNetflixProfile: () => Promise<boolean>;
  getUserMemory: () => Promise<UserMemorySnapshot>;
  setUserMemoryEnabled: (enabled: boolean) => Promise<UserMemorySnapshot>;
  addUserMemory: (text: string) => Promise<MemoryEditResult>;
  updateUserMemory: (id: string, text: string, shown: string) => Promise<MemoryEditResult>;
  deleteUserMemory: (id: string, shown: string) => Promise<MemoryEditResult>;
  clearUserMemory: () => Promise<UserMemorySnapshot>;
  undoUserMemoryNote: (note: MemoryNote) => Promise<{ ok: boolean; snapshot: UserMemorySnapshot }>;
  setUserMemoryBotSelf: (change: BotSelfChange) => Promise<UserMemorySnapshot>;
  onUserMemoryChanged: (cb: (snapshot: UserMemorySnapshot) => void) => () => void;
  getMemoryCurateModel: () => Promise<string>;
  proposeMemoryCuration: (request: MemoryCurateProposeRequest) => Promise<MemoryCurateProposeResult>;
  cancelMemoryCuration: () => Promise<boolean>;
  applyMemoryCuration: (proposalId: string, picks: MemoryCuratePick[]) => Promise<MemoryCurateApplyResult>;
  undoMemoryCuration: () => Promise<{ ok: boolean }>;
  exportUserMemoryFile: () => Promise<MemoryExportFileResult>;
  importUserMemoryFile: () => Promise<MemoryImportResult>;
  listSkills: () => Promise<AgentSkillView[]>;
  restoreBundledSkill: (change: BundledSkillChange) => Promise<SkillSaveResult>;
  setSkillEnabled: (name: string, enabled: boolean) => Promise<AgentSkillView[]>;
  pickSkillImport: (kind: 'folder' | 'file') => Promise<SkillImportResult | null>;
  inspectSkillImport: (source: Exclude<SkillImportSource, { kind: 'path' }>) => Promise<SkillImportResult>;
  installSkills: (previewId: string, keys: string[]) => Promise<SkillInstallResult>;
  discardSkillImport: (previewId: string) => Promise<void>;
  readSkill: (name: string) => Promise<SkillFilesView | null>;
  saveSkill: (name: string, files: SkillTextFiles) => Promise<SkillSaveResult>;
  createSkill: (files: SkillTextFiles) => Promise<SkillSaveResult>;
  deleteSkill: (name: string) => Promise<AgentSkillView[]>;
  exportSkill: (name: string) => Promise<boolean>;
  openSkillFolder: (name?: string) => Promise<boolean>;
  onSkillsChanged: (cb: (skills: AgentSkillView[]) => void) => () => void;
  agentAccess: (request: AccessRequest) => Promise<AgentAccessView>;
  listTrustedCommands: () => Promise<TrustedCommand[]>;
  removeTrustedCommand: (entry: Pick<TrustedCommand, 'program' | 'verb'>) => Promise<TrustedCommand[]>;
  clearTrustedCommands: () => Promise<TrustedCommand[]>;
  onTrustedCommandsChanged: (cb: (list: TrustedCommand[]) => void) => () => void;
  draftSkill: (request: SkillDraftRequest) => Promise<SkillDraftResult>;
  onSkillDraftProgress: (cb: (progress: SkillDraftProgress) => void) => () => void;
  trySkill: (request: SkillTryRequest) => Promise<SkillTryResult>;
  consultLegal: (preview: string, providerUrl?: string, previousAnswer?: string) => Promise<LegalConsultationResult>;
  cancelLegalConsultation: () => Promise<void>;
  testSkill: (request: SkillTestRequest) => Promise<SkillTestResult>;
  cancelSkillDraft: () => Promise<void>;
  getSkillDraftModel: () => Promise<string>;
  checkSkillUpdates: () => Promise<AgentSkillView[]>;
  getWritingToolsModel: () => Promise<string>;
  runWritingTools: (request: WritingToolsRequest) => Promise<WritingToolsResult>;
  cancelWritingTools: (id: string) => Promise<boolean>;
  onWritingToolsProgress: (cb: (progress: WritingToolsProgress) => void) => () => void;
  suggestAiName: (request: AiNameRequest) => Promise<AiNameResult>;
  cancelAiName: (id: string) => Promise<boolean>;
  assistFlowEdit: (request: FlowAssistEditRequest) => Promise<FlowAssistEditResult>;
  assistFlowExplain: (request: FlowAssistExplainRequest) => Promise<FlowAssistExplainResult>;
  assistFlowNames: (request: FlowAssistNamesRequest) => Promise<FlowAssistNamesResult>;
  assistFlowKeys: (request: FlowAssistKeysRequest) => Promise<FlowAssistKeysResult>;
  cancelFlowAssist: (id: string) => Promise<boolean>;
  runDocAssistant: (request: DocAssistantRequest) => Promise<DocAssistantResult>;
  cancelDocAssistant: (id: string) => Promise<boolean>;
  onDocAssistantProgress: (cb: (progress: DocAssistantProgress) => void) => () => void;
  runTranslate: (request: TranslateRequest) => Promise<TranslateResult>;
  cancelTranslate: (id: string) => Promise<boolean>;
  onTranslateProgress: (cb: (progress: TranslateProgress) => void) => () => void;
  translateConversation: (request: ConversationTranslateRequest) => Promise<ConversationTranslateResult>;
  cancelTranslateConversation: (id: string) => Promise<boolean>;
  onTranslateConversationProgress: (cb: (progress: ConversationTranslateProgress) => void) => () => void;
  setTurnTranslation: (request: TurnTranslationRequest) => Promise<TurnTranslationResult>;
  getGeminiModels: () => Promise<GeminiModelState>;
  setGeminiModel: (patch: Partial<GeminiModelChoice>) => Promise<GeminiModelState>;
  refreshGeminiModels: () => Promise<GeminiModelState>;
  onGeminiModelsChanged: (cb: (state: GeminiModelState) => void) => () => void;
  getClaudeModels: () => Promise<ClaudeModelState>;
  setClaudeModel: (patch: Partial<ClaudeModelChoice>) => Promise<ClaudeModelState>;
  refreshClaudeModels: () => Promise<ClaudeModelState>;
  onClaudeModelsChanged: (cb: (state: ClaudeModelState) => void) => () => void;
  getPerplexityModels: () => Promise<PerplexityModelState>;
  setPerplexityModel: (patch: Partial<PerplexityModelChoice>) => Promise<PerplexityModelState>;
  refreshPerplexityModels: () => Promise<PerplexityModelState>;
  onPerplexityModelsChanged: (cb: (state: PerplexityModelState) => void) => () => void;
  getChatgptModels: () => Promise<ChatgptModelState>;
  setChatgptModel: (patch: Partial<ChatgptModelChoice>) => Promise<ChatgptModelState>;
  refreshChatgptModels: () => Promise<ChatgptModelState>;
  onChatgptModelsChanged: (cb: (state: ChatgptModelState) => void) => () => void;
  getSecretHealth: () => Promise<SecretHealth>;
  deleteBrokenSecret: (target: SecretTarget) => Promise<{ ok: boolean }>;
  onSecretHealthChanged: (cb: (health: SecretHealth) => void) => () => void;

  getFileList: () => Promise<OutputFile[]>;
  searchFileList: (query: string) => Promise<OutputFile[]>;
  getFileContent: (filePath: string) => Promise<string | null>;
  deleteFile: (filePath: string) => Promise<TrashResult>;
  deleteFiles: (filePaths: string[]) => Promise<TrashResult>;
  deleteFilesPermanently: (filePaths: string[]) => Promise<number>;
  deleteAllFiles: () => Promise<number>;
  listTrash: () => Promise<TrashedConversation[]>;
  restoreFromTrash: (trashIds: string[]) => Promise<string[]>;
  purgeTrash: (trashIds: string[] | 'all') => Promise<number>;
  onTrashChanged: (cb: (count: number) => void) => () => void;
  updateFileH1: (filePath: string, title: string) => Promise<boolean>;
  setConversationsPinned: (request: ConversationPinRequest) => Promise<number>;
  setConversationMenuTarget: (target: ConversationMenuTarget | null) => Promise<boolean>;
  onConversationMenuCommand: (cb: (event: ConversationMenuCommandEvent) => void) => () => void;
  editTurnResponse: (request: ResponseEditRequest) => Promise<ResponseEditResult>;
  rewindConversation: (request: PromptRewindRequest) => Promise<PromptRewindResult>;
  dropFailedTurn: (request: FailedTurnDropRequest) => Promise<FailedTurnDropResult>;
  listConversationVersions: (filePath: string) => Promise<ConversationHistoryList>;
  getConversationVersion: (filePath: string, vid: string) => Promise<string | null>;
  restoreConversationVersion: (filePath: string, vid: string) => Promise<ConversationRestoreResult>;
  deleteConversationVersion: (filePath: string, vid: string) => Promise<boolean>;
  deleteConversationVersions: (filePath: string) => Promise<boolean>;
  keepConversationBeforeReload: (filePath: string, previous: string) => Promise<boolean>;
  notionConnected: () => Promise<boolean>;
  notionSearch: (query: string) => Promise<NotionSearchResult>;
  notionBrowse: (cursor: string | null) => Promise<NotionBrowseResult>;
  notionImport: (input: string) => Promise<NotionImportResult>;
  notionStatus: (filePath: string) => Promise<NotionDocStatus | null>;
  notionPull: (filePath: string) => Promise<NotionPullResult>;
  notionPush: (filePath: string, ids: string[], title: string | null) => Promise<NotionPushResult>;
  notionResolve: (filePath: string, key: string, choice: 'mine' | 'theirs') => Promise<boolean>;
  notionRevert: (filePath: string, id: string) => Promise<boolean>;
  ytdlToolsGet: () => Promise<YtdlToolsState>;
  ytdlToolsInstall: () => Promise<YtdlToolsState>;
  ytdlToolsCheckUpdate: () => Promise<YtdlToolsState>;
  ytdlToolsRemove: () => Promise<YtdlToolsState>;
  ytdlToolsSetCustom: (paths: { ytdlp: string; ffmpegDir: string } | null) => Promise<YtdlToolsState>;
  ytdlToolsSetNightly: (on: boolean) => Promise<YtdlToolsState>;
  onYtdlToolsState: (cb: (state: YtdlToolsState) => void) => () => void;
  managedToolsGet: () => Promise<ManagedToolState[]>;
  managedToolsInstall: (id: ManagedToolId) => Promise<ManagedToolState[]>;
  managedToolsCheckUpdate: (id: ManagedToolId) => Promise<ManagedToolState[]>;
  managedToolsRemove: (id: ManagedToolId) => Promise<ManagedToolState[]>;
  managedToolsSetCustom: (id: ManagedToolId, file: string | null) => Promise<ManagedToolState[]>;
  onManagedToolState: (cb: (state: ManagedToolState) => void) => () => void;
  getDownloadsKeep: () => Promise<DownloadsKeep>;
  setDownloadsKeep: (choice: DownloadsKeep) => Promise<DownloadsKeep>;
  getBotDownloadCap: () => Promise<BotDownloadCap>;
  setBotDownloadCap: (choice: BotDownloadCap) => Promise<BotDownloadCap>;
  getBotUserDownloadCaps: () => Promise<Record<string, BotDownloadCap>>;
  setBotUserDownloadCap: (request: { platform: string; userId: string; cap: BotDownloadCap | null }) => Promise<Record<string, BotDownloadCap>>;
  startConversation: (prompt: string) => Promise<StartedConversation | null>;
  importConversations: (filePaths: string[]) => Promise<ConversationImportResult>;
  startFileDrag: (filePaths: string[]) => void;
  moveConversations: (filePaths: string[], folder: string) => Promise<ConversationMoveResult>;
  onConversationMoved: (cb: (event: ConversationMovedEvent) => void) => () => void;
  listFolders: () => Promise<ConversationFolder[]>;
  createFolder: (name: string, options?: { restoring?: boolean }) => Promise<FolderActionResult>;
  renameFolder: (from: string, to: string) => Promise<FolderActionResult>;
  deleteFolder: (name: string) => Promise<FolderDeleteResult>;
  onFolderListChanged: (cb: (folders: ConversationFolder[]) => void) => () => void;

  getHotkey: () => Promise<string>;
  updateHotkey: (hotkey: string) => Promise<HotkeyBindResult>;
  getRegionHotkey: () => Promise<string>;
  updateRegionHotkey: (hotkey: string) => Promise<HotkeyBindResult>;
  takeRegionCapture: () => Promise<StashedAttachment | null>;
  onRegionCaptureReady: (cb: () => void) => () => void;
  setHotkeyPaused: (paused: boolean) => Promise<boolean>;
  getShortcuts: () => Promise<Record<string, ShortcutOverride>>;
  updateShortcuts: (changes: Record<string, ShortcutOverride | null>) => Promise<Record<string, ShortcutOverride>>;
  getAiUrl: () => Promise<string>;
  updateAiUrl: (url: string) => Promise<boolean>;
  onAiUrlChanged: (cb: (url: string, mine?: boolean) => void) => () => void;
  onSettingsChanged: (cb: () => void) => () => void;
  getHiddenSources: () => Promise<HiddenSources>;
  updateHiddenSources: (next: HiddenSources) => Promise<{ ok: boolean }>;

  getLanguageList: () => Promise<string[]>;
  getLanguageContent: (lang: string) => Promise<Record<string, unknown> | null>;
  openLanguagesFolder: () => Promise<boolean>;
  getCurrentLocale: () => Promise<{ locale: string; setByUser: boolean }>;
  setLocaleAuto: (lang: string) => Promise<boolean>;

  checkForUpdates: () => Promise<boolean>;
  installUpdate: () => Promise<boolean>;
  getUpdateSource: () => Promise<UpdateSource>;
  onUpdateAvailable: (cb: (payload: UpdateAvailablePayload) => void) => () => void;
  onUpdateDownloaded: (cb: (payload: UpdateAvailablePayload) => void) => () => void;
  onUpdateNotAvailable: (cb: () => void) => () => void;
  onUpdateError: (cb: () => void) => () => void;
  openExternalUrl: (url: string) => Promise<boolean>;
  getAppVersion: () => Promise<string>;
  getAppIconDataUrl: () => Promise<string>;

  getSyncSystemLanguageToModel: () => Promise<boolean>;
  updateSyncSystemLanguageToModel: (enabled: boolean) => Promise<boolean>;
  getOneShotTemporaryChat: () => Promise<boolean>;
  updateOneShotTemporaryChat: (enabled: boolean) => Promise<boolean>;
  getProviderFallback: () => Promise<boolean>;
  updateProviderFallback: (enabled: boolean) => Promise<boolean>;
  getNotifyOnComplete: () => Promise<boolean>;
  updateNotifyOnComplete: (enabled: boolean) => Promise<boolean>;
  getNotifyEvents: () => Promise<NotifyEventPrefs>;
  updateNotifyEvents: (prefs: Partial<NotifyEventPrefs>) => Promise<NotifyEventPrefs>;
  getNotifyRefused: () => Promise<boolean>;
  openNotifySystemSettings: () => Promise<void>;
  getPromptPreferences: () => Promise<PromptPreferences>;
  getLinkAnalysisPreferences: () => Promise<LinkAnalysisPreferences>;
  updateLinkAnalysisPreferences: (prefs: Partial<LinkAnalysisPreferences>) => Promise<LinkAnalysisPreferences>;
  generatePromptDraft: (request: PromptAuthorRequest) => Promise<PromptAuthorResult>;
  cancelPromptDraft: (id: string) => Promise<boolean>;
  updatePromptPreferences: (prefs: Partial<PromptPreferences>) => Promise<boolean>;
  getYoutubePrompt: () => Promise<string>;
  updateYoutubePrompt: (prompt: string) => Promise<boolean>;
  getStoryStyle: () => Promise<StoryStyle>;
  updateStoryStyle: (style: StoryStyle) => Promise<StoryStyle>;
  getResponseTimeout: () => Promise<number>;
  updateResponseTimeout: (ms: number) => Promise<boolean>;
  resetSettings: () => Promise<SettingsSnapshot | null>;

  triggerPromptWithOptions: (options: PromptTriggerOptions) => Promise<string | null>;
  stopChatSend: (sendId: string) => Promise<boolean>;
  cancelQueueTask: (taskId: string) => Promise<boolean>;
  forceSkipActiveTask: (taskId: string) => Promise<boolean>;
  setCurrentLocale: (lang: string) => Promise<boolean>;

  copyTextToClipboard: (text: string) => Promise<boolean>;
  stashAttachmentBytes: (request: AttachmentStashRequest) => Promise<StashedAttachment>;
  attachmentFromClipboard: () => Promise<StashedAttachment | null>;
  attachmentsLeft: (paths: string[]) => Promise<Pick<StashedAttachment, 'path' | 'size'>[]>;
  clipboardPastePaths: () => Promise<string[]>;
  getPathForFile: (file: File) => string;
  showInFolder: (filePath: string) => Promise<void>;
  exportConversationMarkdown: (filePath: string) => Promise<MarkdownCaptureResult>;
  openPath: (filePath: string) => Promise<boolean>;
  openFileWith: (filePath: string) => Promise<boolean>;
  turnFileAction: (action: TurnFileAction, filePath: string) => Promise<boolean>;
  copyFilesToClipboard: (filePaths: string[]) => Promise<number>;
  openConfigDir: () => Promise<boolean>;
  openLogDir: () => Promise<boolean>;
  getLogHistory: (request: LogHistoryRequest) => Promise<LogHistoryResult>;
  openThirdPartyLicenses: () => Promise<boolean>;
  backupGetCategories: () => Promise<BackupCategoryInfo[]>;
  backupExport: (categories: BackupCategoryId[], namePrefix?: string) => Promise<BackupExportResult>;
  backupInspect: (zipPath: string) => Promise<BackupInspectResult>;
  backupImport: (zipPath: string, categories: BackupCategoryId[]) => Promise<BackupImportResult>;
  restorePointList: () => Promise<RestorePointInfo[]>;
  restorePointApply: (id: string) => Promise<BackupImportResult>;
  restorePointDelete: (id: string) => Promise<boolean>;
  onRestorePointsChanged: (cb: (points: RestorePointInfo[]) => void) => () => void;
  selectPath: (request?: SelectPathRequest) => Promise<SelectPathResult | null>;
  captureMarkdownDocument: (request: MarkdownCaptureRequest) => Promise<MarkdownCaptureResult>;
  batchCaptureStart: (format: BatchCaptureFormat, items: BatchCaptureItem[]) => Promise<BatchCaptureResult>;
  batchCaptureStop: () => Promise<boolean>;
  onBatchCaptureProgress: (cb: (progress: BatchCaptureProgress) => void) => () => void;
  exportFilesZip: (filePaths: string[]) => Promise<ZipExportResult>;
  getShareSettings: () => Promise<ShareSettings>;
  updateShareSettings: (patch: Partial<ShareSettings>) => Promise<ShareSettings>;
  shareCreateLink: (request: ShareLinkRequest) => Promise<ShareLinkResult>;
  shareRevokeLink: (deleteUrl: string) => Promise<ShareLinkResult>;

  getTelegramSettings: () => Promise<TelegramSettingsSnapshot>;
  updateTelegramEnabled: (enabled: boolean) => Promise<boolean>;
  updateTelegramBotToken: (token: string) => Promise<{ ok: boolean; message?: string }>;
  updateTelegramLargeUpload: (input: TelegramLargeUploadInput) => Promise<TelegramLargeUploadResult>;
  clearTelegramLargeUpload: () => Promise<TelegramLargeUploadResult>;
  testTelegramLargeUpload: (input: TelegramLargeUploadInput) => Promise<TelegramLargeUploadResult>;
  updateTelegramAllowGroupCommands: (enabled: boolean) => Promise<boolean>;
  updateTelegramReplaceLinkMessage: (enabled: boolean) => Promise<boolean>;
  getBotProviderCommands: () => Promise<Record<Provider, BotProviderCommand>>;
  updateBotProviderCommands: (commands: Record<Provider, BotProviderCommand>) => Promise<boolean>;
  getBotBuiltinCommands: () => Promise<BotBuiltinCommands>;
  updateBotBuiltinCommands: (commands: BotBuiltinCommands) => Promise<boolean>;
  getBotByokCommands: () => Promise<BotByokCommandInfo[]>;
  updateBotByokCommand: (id: string, enabled: boolean) => Promise<boolean>;
  updateTelegramLlmDirect: (config: BotLlmDirectConfig) => Promise<boolean>;
  generateTelegramPairingCode: () => Promise<{ code: string; expiresAt: string } | null>;
  revokeTelegramPairingCode: (code: string) => Promise<boolean>;
  unpairTelegramUser: (userId: number) => Promise<boolean>;
  forgetTelegramChannel: (chatId: number) => Promise<boolean>;

  getLineSettings: () => Promise<LineSettingsSnapshot>;
  listLineChats: (account?: string) => Promise<LineChatListResult>;
  listLineSelfTargets: (account?: string) => Promise<LineSelfTargetListResult>;
  lineImageRelays: (update?: LineImageRelay) => Promise<LineImageRelay[]>;
  listLineAccounts: (written?: string) => Promise<LineAccountsResult>;
  labelLineAccount: (id: string, label: string) => Promise<LineAccountsResult>;
  logoutLineAccount: (id: string, history: 'keep' | 'delete') => Promise<LineAccountsResult>;
  setLineAccountScope: (scope: string) => Promise<LineAccountsResult>;
  syncLineAccounts: (id?: string) => Promise<LineAccountsResult>;
  setLineAccountBot: (id: string, on: boolean) => Promise<LineAccountsResult>;
  setLineAccountRelogin: (id: string, on: boolean) => Promise<LineAccountsResult>;
  setLinePcInUse: (on: boolean) => Promise<LineAccountsResult>;
  getLinePcInUse: () => Promise<boolean>;
  onLinePcInUse: (cb: (inUse: boolean) => void) => () => void;
  startLineLogin: (start: LineLoginStart) => Promise<LineLoginResult>;
  pollLineLogin: (session: string) => Promise<LineLoginResult>;
  cancelLineLogin: (session: string) => Promise<{ ok: boolean }>;
  updateLineEnabled: (enabled: boolean) => Promise<{ ok: boolean; message?: string }>;
  updateLineCredentials: (creds: LineCredentialsUpdate) => Promise<{ ok: boolean; message?: string }>;
  updateLinePort: (port: number) => Promise<{ ok: boolean; message?: string }>;
  updateLineLlmDirect: (config: BotLlmDirectConfig) => Promise<{ ok: boolean; snapshot: LineSettingsSnapshot }>;
  generateLinePairingCode: () => Promise<{ ok: boolean; snapshot: LineSettingsSnapshot }>;
  revokeLinePairingCode: (code: string) => Promise<{ ok: boolean; snapshot: LineSettingsSnapshot }>;
  unpairLineUser: (userId: string) => Promise<{ ok: boolean; snapshot: LineSettingsSnapshot }>;
  refreshLineAccount: () => Promise<{ ok: boolean; message?: string }>;
  getSocketBotSettings: (platform: SocketBotPlatform) => Promise<SocketBotSettingsSnapshot | null>;
  updateSocketBotEnabled: (platform: SocketBotPlatform, enabled: boolean) => Promise<SocketBotActionResult>;
  updateSocketBotSecrets: (platform: SocketBotPlatform, secrets: Record<string, string>) => Promise<SocketBotActionResult>;
  updateSocketBotLlmDirect: (platform: SocketBotPlatform, config: BotLlmDirectConfig) => Promise<SocketBotActionResult>;
  generateSocketBotPairingCode: (platform: SocketBotPlatform) => Promise<SocketBotActionResult>;
  revokeSocketBotPairingCode: (platform: SocketBotPlatform, code: string) => Promise<SocketBotActionResult>;
  unpairSocketBotUser: (platform: SocketBotPlatform, userId: string) => Promise<SocketBotActionResult>;
  reconnectBot: (platform: BotPlatform) => Promise<void>;
  setBotPermissions: (request: BotSetPermissionsRequest) => Promise<BotSetPermissionsResult>;
  setBotDefaultGrants: (request: BotSetDefaultGrantsRequest) => Promise<BotSetDefaultGrantsResult>;
  setBotGroupPermissions: (request: BotSetGroupPermissionsRequest) => Promise<BotSetGroupPermissionsResult>;
  setBotBlocked: (request: BotSetBlockedRequest) => Promise<BotSetBlockedResult>;
  approveBotPairingRequest: (request: BotApprovePairingRequest) => Promise<BotApprovePairingResult>;
  getBotAudience: (platform: BotPlatform) => Promise<BotAudienceSnapshot>;

  getDataKeyStatus: (name: string) => Promise<DataKeyStatus>;
  updateDataKey: (name: string, value: string) => Promise<{ ok: boolean }>;
  listCalendars: () => Promise<CalendarSummary[]>;
  saveCalendar: (request: CalendarSaveRequest) => Promise<CalendarSaveResult>;
  removeCalendar: (id: string) => Promise<CalendarSummary[]>;
  testCalendar: (request: CalendarTestRequest) => Promise<CalendarTestResult>;
  listCalDav: () => Promise<CalDavSnapshot>;
  saveCalDav: (input: CalDavAccountInput) => Promise<CalDavSaveResult>;
  removeCalDav: (id: string) => Promise<CalDavSnapshot>;
  refreshCalDav: (id: string) => Promise<CalDavRefreshResult>;
  getEmailSettings: () => Promise<EmailSettingsSnapshot>;
  updateEmailCredentials: (input: MailAccountInput) => Promise<MailAccountSaveResult>;
  removeMailAccount: (id: string) => Promise<EmailSettingsSnapshot>;
  setDefaultMailAccount: (id: string) => Promise<EmailSettingsSnapshot>;
  signInMicrosoftMail: (id?: string) => Promise<MailAccountSaveResult>;
  cancelMicrosoftMail: () => Promise<void>;

  getByokSettings: () => Promise<ByokSettingsSnapshot>;
  onByokChanged: (cb: () => void) => () => void;
  saveByokInstance: (req: ByokInstanceSaveRequest) => Promise<{ ok: boolean; snapshot: ByokSettingsSnapshot }>;
  deleteByokInstance: (id: string) => Promise<{ ok: boolean; snapshot: ByokSettingsSnapshot }>;
  listByokModels: (req: ByokConnectionProbe) => Promise<ByokModelsResult>;
  testByokInstance: (req: ByokConnectionProbe) => Promise<ByokTestResult>;
  testByokKeys: (ids?: string[]) => Promise<ByokKeyTestResult[]>;
  saveByokGroup: (req: ByokGroupSaveRequest) => Promise<{ ok: boolean; snapshot: ByokSettingsSnapshot }>;
  deleteByokGroup: (id: string) => Promise<{ ok: boolean; snapshot: ByokSettingsSnapshot }>;
  getMcpServers: () => Promise<McpServerView[]>;
  saveMcpServer: (req: McpServerSaveRequest) => Promise<McpServerActionResult>;
  deleteMcpServer: (id: string) => Promise<McpServerActionResult>;
  connectMcpServer: (id: string) => Promise<McpServerActionResult>;
  disconnectMcpServer: (id: string) => Promise<McpServerActionResult>;
  askBeforeMcpWrites: (id: string) => Promise<McpServerActionResult>;
  setBuiltinConnectorEnabled: (id: string, enabled: boolean) => Promise<McpServerActionResult>;
  onMcpServerStatus: (cb: (servers: McpServerView[]) => void) => () => void;
  getMcpFlowTools: (req: McpFlowToolsRequest) => Promise<McpFlowToolsResult>;

  getTempChatMode: () => Promise<boolean>;
  setTempChatMode: (enabled: boolean) => Promise<boolean>;
  onTempChatModeChanged: (cb: (enabled: boolean) => void) => () => void;
  onTempChatResult: (cb: (payload: TempChatResult) => void) => () => void;

  getMetrics: () => Promise<MetricsSnapshot>;
  getConversationTokenStats: () => Promise<ConversationTokenStats>;
  resetMetrics: () => Promise<MetricsSnapshot>;
  getMetricsEnabled: () => Promise<boolean>;
  updateMetricsEnabled: (enabled: boolean) => Promise<boolean>;
  onMetricsChanged: (cb: (snapshot: MetricsSnapshot) => void) => () => void;
  getFlowMetrics: () => Promise<FlowMetricsSnapshot>;
  getFlowHabit: (flowId: string) => Promise<ScheduleHabit | null>;
  dismissFlowHabit: (flowId: string) => Promise<void>;
  onFlowMetricsChanged: (cb: (snapshot: FlowMetricsSnapshot) => void) => () => void;

  getCloseToTray: () => Promise<boolean>;
  updateCloseToTray: (enabled: boolean) => Promise<boolean>;

  getLaunchAtStartup: () => Promise<boolean>;
  updateLaunchAtStartup: (enabled: boolean) => Promise<boolean>;

  onNavigateSettings: (cb: (category?: string) => void) => () => void;

  onNotifyOnCompleteChanged: (cb: (enabled: boolean) => void) => () => void;
  onNotifyRefusedChanged: (cb: (refused: boolean) => void) => () => void;
  onLaunchAtStartupChanged: (cb: (enabled: boolean) => void) => () => void;

  isWindowMaximized: () => Promise<boolean>;
  onWindowMaximizedChanged: (cb: (maximized: boolean) => void) => () => void;
  onTrackpadGesture: (cb: (event: TrackpadGestureEvent) => void) => () => void;

  onShowCloseDialog: (cb: () => void) => () => void;
  respondCloseDialog: (action: 'quit' | 'hide', remember: boolean) => void;

  onAgentConfirm: (cb: (payload: AgentConfirmPayload) => void) => () => void;
  onAgentConfirmDismiss: (cb: (id: string, answered: boolean) => void) => () => void;
  respondAgentConfirm: (id: string, choice: AgentConfirmChoice, answer?: FormAnswer) => Promise<ConfirmReply>;
  previewAgentConfirm: (id: string, answer: FormAnswer) => Promise<FormPreviewReply>;
  readWidget: (query: WidgetQuery) => Promise<WidgetReply>;

  onCloseToTrayChanged: (cb: (enabled: boolean) => void) => () => void;

  getTheme: () => Promise<string>;
  updateTheme: (theme: string) => Promise<boolean>;
  getBackdropMotion: () => Promise<boolean>;
  updateBackdropMotion: (moves: boolean) => Promise<boolean>;
  getLayoutMode: () => Promise<string>;
  updateLayoutMode: (mode: string) => Promise<boolean>;
  getShowTokenUsage: () => Promise<boolean>;
  updateShowTokenUsage: (show: boolean) => Promise<boolean>;
  getShowRecap: () => Promise<boolean>;
  updateShowRecap: (show: boolean) => Promise<boolean>;
  getLinkRecognition: () => Promise<LinkRecognitionState>;
  setLinkRecognition: (target: LinkRecognitionTarget, on: boolean) => Promise<LinkRecognitionState>;
  onLinkRecognitionChanged: (cb: (state: LinkRecognitionState) => void) => () => void;
  getMarkdownZoom: () => Promise<number>;
  updateMarkdownZoom: (zoom: number) => Promise<boolean>;
  onReadingZoomCommand: (cb: (command: ReadingZoomCommand) => void) => () => void;
  getSystemTextScale: () => Promise<number>;
  onSystemTextScaleChanged: (cb: (percent: number) => void) => () => void;
  getReadingPrefs: () => Promise<ReadingPrefs>;
  updateReadingPrefs: (patch: Partial<ReadingPrefs>) => Promise<ReadingPrefs>;
  getSidebarView: () => Promise<SidebarViewPrefs>;
  updateSidebarView: (patch: Partial<SidebarViewPrefs>) => Promise<SidebarViewPrefs>;
  getCaptureSettings: () => Promise<CaptureSettings>;
  updateCaptureSettings: (settings: Partial<CaptureSettings>) => Promise<boolean>;
  getQuickExport: () => Promise<QuickExportSettings>;
  updateQuickExport: (settings: QuickExportSettings) => Promise<HotkeyBindResult>;

  getFlows: () => Promise<FlowDefinition[]>;
  saveFlow: (flow: FlowDefinition, source?: FlowSaveSource, reviewed?: boolean) => Promise<FlowSaveReply>;
  listFlowVersions: (flowId: string) => Promise<FlowVersionList>;
  restoreFlowVersion: (flowId: string, vid: string) => Promise<FlowVersionRestoreResult>;
  deleteFlowVersion: (flowId: string, vid: string) => Promise<boolean>;
  clearFlowVersions: (flowId: string) => Promise<boolean>;
  deleteFlow: (flowId: string) => Promise<boolean>;
  deleteFlows: (flowIds: string[]) => Promise<boolean>;
  setFlowsEnabled: (flowIds: string[], enabled: boolean) => Promise<FlowDefinition[]>;
  duplicateFlow: (flowId: string) => Promise<FlowDefinition | null>;
  reorderFlows: (orderedIds: string[]) => Promise<FlowDefinition[]>;
  listFlowFolders: () => Promise<FlowFolder[]>;
  createFlowFolder: (name: string, restoreIds?: string[]) => Promise<FlowFolderResult>;
  renameFlowFolder: (from: string, to: string) => Promise<FlowFolderResult>;
  deleteFlowFolder: (name: string) => Promise<FlowFolderDeleteResult>;
  moveFlowsToFolder: (flowIds: string[], folder: string, before?: string) => Promise<FlowFolderMoveResult>;
  onFlowFoldersChanged: (cb: (folders: FlowFolder[]) => void) => () => void;
  runFlowFolder: (folder: string) => Promise<FlowFolderRunStartResult>;
  stopFlowFolderRun: (folder: string) => Promise<boolean>;
  listFlowFolderRuns: () => Promise<FlowFolderRunState[]>;
  onFlowFolderRunsChanged: (cb: (states: FlowFolderRunState[]) => void) => () => void;
  getFlowSortModel: () => Promise<string>;
  proposeFlowSort: (request: FlowSortProposeRequest) => Promise<FlowSortProposeResult>;
  cancelFlowSort: () => Promise<boolean>;
  applyFlowSort: (proposalId: string, picks: FlowSortPick[]) => Promise<FlowSortApplyResult>;
  undoFlowSort: () => Promise<FlowSortUndoResult>;
  executeFlow: (flowId: string) => Promise<FlowExecutionResult>;
  runChatCommand: (flowId: string, command: string, input: string, conversationPath?: string, progressId?: string, modelUrl?: string, attachments?: string[]) => Promise<ChatCommandResult>;
  onChatCommandProgress: (cb: (payload: { progressId: string; progress: StepProgress }) => void) => () => void;
  runAgentCommand: (goal: string, targetUrl: string, runId: string, conversationPath?: string, attachments?: string[], mcpServerIds?: string[], web?: boolean, knowledgeOnly?: boolean, knowledgeFiles?: KnowledgeFileScope) => Promise<AgentCommandResult>;
  setConversationConnectors: (filePath: string, serverIds: string[], web?: boolean, agent?: boolean, knowledgeOnly?: boolean, knowledgeFiles?: KnowledgeFileScope) => Promise<boolean>;
  resumeAgentRun: (runId: string, answer?: string, providerUrl?: string, attachments?: string[]) => Promise<AgentCommandResult>;
  cancelAgentRun: (runId: string, takeBack?: boolean) => Promise<boolean>;
  noteAgentRun: (runId: string, text: string) => Promise<boolean>;
  listResumableAgentRuns: () => Promise<AgentRunSummary[]>;
  getAgentRun: (runId: string) => Promise<AgentRunState | null>;
  discardAgentRun: (runId: string) => Promise<boolean>;
  onAgentTrace: (cb: (payload: AgentTracePayload) => void) => () => void;
  abortFlow: (flowId: string) => Promise<boolean>;
  stopChatCommand: (progressId: string) => Promise<boolean>;
  generateFlow: (request: FlowBuildRequestPayload) => Promise<FlowBuildOutcome>;
  onFlowBuildProgress: (cb: (payload: FlowBuildPayload) => void) => () => void;
  getFlowAiUrl: () => Promise<string>;
  previewSchedule: (trigger: TriggerConfig) => Promise<SchedulePreview>;
  getWatchMissing: () => Promise<string[]>;
  getFlowSetupBlockers: (skills: SkillType[]) => Promise<FlowBuildBlocker[]>;
  onWatchMissing: (cb: (flowIds: string[]) => void) => () => void;
  getLineAccountsOff: () => Promise<string[]>;
  onLineAccountsOff: (cb: (accounts: string[]) => void) => () => void;
  exportFlow: (flow: FlowDefinition) => Promise<boolean>;
  exportFlowResult: (content: string, defaultFileName: string) => Promise<boolean>;
  onFlowExecutionLog: (cb: (log: FlowExecutionLog) => void) => () => void;
  onFlowExecutionStarted: (cb: (event: FlowExecutionEvent) => void) => () => void;
  onFlowExecutionEnded: (cb: (event: FlowExecutionEvent) => void) => () => void;
  onFlowCreated: (cb: (flow: FlowDefinition) => void) => () => void;
  onFlowUpdated: (cb: (flow: FlowDefinition) => void) => () => void;
  onFlowRemoved: (cb: (flowId: string) => void) => () => void;
  onFlowsChanged: (cb: () => void) => () => void;

  rssHasCheckpoint: (stepId: string) => Promise<boolean>;
  rssClearCheckpoint: (stepId: string) => Promise<boolean>;
  rssDiscoverFeed: (siteUrl: string) => Promise<FeedDiscoveryResult>;
  rssPreviewFeed: (request: FeedPreviewRequest) => Promise<FeedPreviewResult>;
  rssCancelPreview: (slot: string) => Promise<boolean>;
  rssAnalyzeKinds: (request: FeedKindsRequest) => Promise<FeedKindsResult>;
  rssTrySkip: (request: FeedSkipTryRequest) => Promise<FeedSkipTryResult>;
  rssCancelSkipSetup: (slot: string) => Promise<boolean>;
  rssSkippedList: (stepId: string) => Promise<SkippedArticle[]>;

  scraperHasCheckpoint: (stepId: string) => Promise<boolean>;
  scraperClearCheckpoint: (stepId: string) => Promise<boolean>;
  scraperPickSelector: (args: ScraperPickRequest) => Promise<ScraperPickResult | null>;

  ytSubsHasCheckpoint: (stepId: string) => Promise<boolean>;
  ytSubsClearCheckpoint: (stepId: string) => Promise<boolean>;
  xPostsHasCheckpoint: (stepId: string) => Promise<boolean>;
  xPostsClearCheckpoint: (stepId: string) => Promise<boolean>;
  pttBoardHasCheckpoint: (stepId: string) => Promise<boolean>;
  pttBoardClearCheckpoint: (stepId: string) => Promise<boolean>;
  lineReadHasCheckpoint: (stepId: string) => Promise<boolean>;
  lineReadClearCheckpoint: (stepId: string) => Promise<boolean>;
  pttFindBoards: (query: string) => Promise<PttBoardChoice[]>;
  pttPreviewBoard: (request: PttBoardPreviewRequest) => Promise<PttBoardPreviewResult>;
  pttCancelPreview: (slot: string) => Promise<boolean>;
  pricePagePreview: (request: PricePageRequest) => Promise<PricePagePreview>;
  pricePageCancelPreview: (slot: string) => Promise<boolean>;
  kbList: () => Promise<{ bases: KnowledgeBase[]; statuses: KnowledgeStatus[] }>;
  kbPickFolder: () => Promise<string | null>;
  kbSave: (request: KnowledgeSaveRequest) => Promise<{ bases: KnowledgeBase[] } | { error: KnowledgeSaveError }>;
  kbRemove: (id: string) => Promise<KnowledgeBase[]>;
  kbSync: (id: string) => Promise<boolean>;
  kbOpenCitation: (url: string) => Promise<boolean>;
  kbOpenFolder: (id: string) => Promise<boolean>;
  kbFiles: (id: string, rel?: string) => Promise<{ files: KnowledgeFile[]; analysis: KnowledgeAnalysisEvent[] }>;
  kbFileDetail: (id: string, rel: string) => Promise<KnowledgeFileDetail | null>;
  kbFilePreview: (id: string, rel: string) => Promise<KnowledgeFilePreview | null>;
  kbSearch: (id: string, query: string) => Promise<KnowledgeSearchResult | null>;
  kbPickFiles: () => Promise<string[]>;
  kbImport: (id: string, paths: string[]) => Promise<KnowledgeImportResult | null>;
  kbDeleteFiles: (id: string, rels: string[]) => Promise<number>;
  kbOpenFile: (id: string, rel: string) => Promise<boolean>;
  kbRevealFile: (id: string, rel: string) => Promise<boolean>;
  kbAnalyze: (id: string, rels: string[], model: string) => Promise<boolean>;
  kbAnalyzeCancel: (id: string, rels: string[]) => Promise<void>;
  kbAiClear: (id: string, rels: string[]) => Promise<number>;
  onKbAnalysis: (cb: (event: KnowledgeAnalysisEvent) => void) => () => void;
  onKbStatus: (cb: (status: KnowledgeStatus) => void) => () => void;
  onKbChanged: (cb: (bases: KnowledgeBase[]) => void) => () => void;
};

export interface ApiTransport {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  invoke: (channel: string, ...args: unknown[]) => Promise<any>;
  send: (channel: string, ...args: unknown[]) => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  on: (channel: string, listener: (event: any, ...args: any[]) => void) => unknown;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  removeListener: (channel: string, listener: (event: any, ...args: any[]) => void) => unknown;
}

export function createElectronApi(ipcRenderer: ApiTransport, getPathForFile: (file: File) => string, showsUntried = false): ElectronAPI {
  return {
    showsUntried,
    showWorker: () => ipcRenderer.send(IPC.SHOW_WORKER),
    openSiteVerification: (site) => ipcRenderer.send(IPC.SITE_VERIFICATION_OPEN, site),
    minimizeWindow: () => ipcRenderer.send(IPC.WINDOW_MINIMIZE),
    maximizeWindow: () => ipcRenderer.send(IPC.WINDOW_MAXIMIZE),
    closeWindow: () => ipcRenderer.send(IPC.WINDOW_CLOSE),

    onLog: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, msg: string) => cb(msg);
      ipcRenderer.on(IPC.LOG, handler);
      return () => ipcRenderer.removeListener(IPC.LOG, handler);
    },
    onStatus: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, status: string) => cb(status);
      ipcRenderer.on(IPC.STATUS, handler);
      return () => ipcRenderer.removeListener(IPC.STATUS, handler);
    },
    onQueueUpdate: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, state: QueueState) => cb(state);
      ipcRenderer.on(IPC.QUEUE_UPDATE, handler);
      return () => ipcRenderer.removeListener(IPC.QUEUE_UPDATE, handler);
    },
    onFileListUpdate: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, files: OutputFile[]) => cb(files);
      ipcRenderer.on(IPC.FILE_LIST, handler);
      return () => ipcRenderer.removeListener(IPC.FILE_LIST, handler);
    },
    onOutputFilesChanged: (cb) => {
      const handler = () => cb();
      ipcRenderer.on(IPC.OUTPUT_FILES_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.OUTPUT_FILES_CHANGED, handler);
    },
    onComposerEditorEvent: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, event: ComposerEditorEventPayload) => cb(event);
      ipcRenderer.on(IPC.COMPOSER_EDITOR_EVENT, handler);
      return () => ipcRenderer.removeListener(IPC.COMPOSER_EDITOR_EVENT, handler);
    },
    openComposerEditor: (text, kind) => ipcRenderer.invoke(IPC.COMPOSER_EDITOR_OPEN, text, kind),
    finishComposerEditor: (id) => ipcRenderer.invoke(IPC.COMPOSER_EDITOR_FINISH, id),
    getExternalEditorSettings: () => ipcRenderer.invoke(IPC.COMPOSER_EDITOR_SETTINGS_GET),
    setExternalEditorSettings: (update) => ipcRenderer.invoke(IPC.COMPOSER_EDITOR_SETTINGS_SET, update),
    onChatTurn: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, event: ChatTurnEvent) => cb(event);
      ipcRenderer.on(IPC.CHAT_TURN, handler);
      return () => ipcRenderer.removeListener(IPC.CHAT_TURN, handler);
    },
    getChatRuns: () => ipcRenderer.invoke(IPC.CHAT_RUNS_GET),
    onChatRuns: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, runs: ChatRun[]) => cb(runs);
      ipcRenderer.on(IPC.CHAT_RUNS, handler);
      return () => ipcRenderer.removeListener(IPC.CHAT_RUNS, handler);
    },
    getShellInfo: (conversationPath) => ipcRenderer.invoke(IPC.CHAT_SHELL_INFO, conversationPath),
    runShellCommand: (request) => ipcRenderer.invoke(IPC.CHAT_SHELL_RUN, request),
    stopShellCommand: (sendId) => ipcRenderer.invoke(IPC.CHAT_SHELL_STOP, sendId),
    onShellOutput: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, event: ShellOutputEvent) => cb(event);
      ipcRenderer.on(IPC.CHAT_SHELL_OUTPUT, handler);
      return () => ipcRenderer.removeListener(IPC.CHAT_SHELL_OUTPUT, handler);
    },
    onAgentTrace: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, payload: AgentTracePayload) => cb(payload);
      ipcRenderer.on(IPC.AGENT_TRACE, handler);
      return () => ipcRenderer.removeListener(IPC.AGENT_TRACE, handler);
    },
    onUiNotification: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, payload: UiNotificationPayload) => cb(payload);
      ipcRenderer.on(IPC.UI_NOTIFICATION, handler);
      return () => ipcRenderer.removeListener(IPC.UI_NOTIFICATION, handler);
    },
    onTelegramRuntime: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, snapshot: TelegramRuntimeSnapshot) => cb(snapshot);
      ipcRenderer.on(IPC.TELEGRAM_RUNTIME, handler);
      return () => ipcRenderer.removeListener(IPC.TELEGRAM_RUNTIME, handler);
    },
    onLineRuntime: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, snapshot: LineRuntimeSnapshot) => cb(snapshot);
      ipcRenderer.on(IPC.LINE_RUNTIME, handler);
      return () => ipcRenderer.removeListener(IPC.LINE_RUNTIME, handler);
    },
    onSocketBotRuntime: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, snapshot: SocketBotRuntimeSnapshot) => cb(snapshot);
      ipcRenderer.on(IPC.SOCKET_BOT_RUNTIME, handler);
      return () => ipcRenderer.removeListener(IPC.SOCKET_BOT_RUNTIME, handler);
    },
    getYobiApiSettings: () => ipcRenderer.invoke(IPC.YOBI_API_GET_SETTINGS),
    updateYobiApiEnabled: (enabled) => ipcRenderer.invoke(IPC.YOBI_API_UPDATE_ENABLED, enabled),
    updateYobiApiServer: (patch) => ipcRenderer.invoke(IPC.YOBI_API_UPDATE_SERVER, patch),
    updateYobiApiModel: (targetUrl) => ipcRenderer.invoke(IPC.YOBI_API_UPDATE_MODEL, targetUrl),
    createYobiApiKey: (name) => ipcRenderer.invoke(IPC.YOBI_API_CREATE_KEY, name),
    renameYobiApiKey: (id, name) => ipcRenderer.invoke(IPC.YOBI_API_RENAME_KEY, id, name),
    setYobiApiKeyFlow: (id, flowId, granted) => ipcRenderer.invoke(IPC.YOBI_API_SET_KEY_FLOWS, id, flowId, granted),
    removeYobiApiKey: (id) => ipcRenderer.invoke(IPC.YOBI_API_REMOVE_KEY, id),
    connectYobiPhone: (request) => ipcRenderer.invoke(IPC.YOBI_API_CONNECT_PHONE, request),
    endYobiPairing: (id) => ipcRenderer.invoke(IPC.YOBI_API_END_PAIRING, id),
    allowYobiJoin: (id, as) => ipcRenderer.invoke(IPC.YOBI_API_ALLOW_JOIN, id, as),
    setYobiLogin: (login, person) => ipcRenderer.invoke(IPC.YOBI_API_SET_LOGIN, login, person),
    dropYobiJoin: (id) => ipcRenderer.invoke(IPC.YOBI_API_DROP_JOIN, id),
    onYobiApiChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, snapshot: YobiApiSnapshot) => cb(snapshot);
      ipcRenderer.on(IPC.YOBI_API_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.YOBI_API_CHANGED, handler);
    },
    savePerson: (id, patch) => ipcRenderer.invoke(IPC.PEOPLE_SAVE, id, patch),
    removePerson: (id) => ipcRenderer.invoke(IPC.PEOPLE_REMOVE, id),
    listPeopleConversations: () => ipcRenderer.invoke(IPC.PEOPLE_DIRECTORY),
    readPersonConversation: (person, conversation) => ipcRenderer.invoke(IPC.PEOPLE_READ, person, conversation),
    copyPersonConversation: (person, conversation) => ipcRenderer.invoke(IPC.PEOPLE_COPY, person, conversation),
    getAccountStatuses: () => ipcRenderer.invoke(IPC.GET_ACCOUNT_STATUSES),
    openAccountLogin: (provider) => ipcRenderer.invoke(IPC.OPEN_ACCOUNT_LOGIN, provider),
    logoutAccount: (provider) => ipcRenderer.invoke(IPC.ACCOUNT_LOGOUT, provider),
    clearProviderData: (provider) => ipcRenderer.invoke(IPC.PROVIDER_CLEAR_DATA, provider),
    onAccountStatusChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, status: AccountStatus) => cb(status);
      ipcRenderer.on(IPC.ACCOUNT_STATUS_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.ACCOUNT_STATUS_CHANGED, handler);
    },
    getSiteAccountStatuses: () => ipcRenderer.invoke(IPC.GET_SITE_ACCOUNT_STATUSES),
    openSiteAccountLogin: (site) => ipcRenderer.invoke(IPC.OPEN_SITE_ACCOUNT_LOGIN, site),
    logoutSiteAccount: (site) => ipcRenderer.invoke(IPC.SITE_ACCOUNT_LOGOUT, site),
    onSiteAccountStatusChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, status: SiteAccountStatus) => cb(status);
      ipcRenderer.on(IPC.SITE_ACCOUNT_STATUS_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.SITE_ACCOUNT_STATUS_CHANGED, handler);
    },
    listNetflixBrowsers: () => ipcRenderer.invoke(IPC.NETFLIX_BROWSERS_LIST),
    setNetflixBrowser: (value) => ipcRenderer.invoke(IPC.NETFLIX_BROWSER_SET, value),
    pickNetflixBrowser: () => ipcRenderer.invoke(IPC.NETFLIX_BROWSER_PICK),
    switchNetflixProfile: () => ipcRenderer.invoke(IPC.NETFLIX_SWITCH_PROFILE),
    getUserMemory: () => ipcRenderer.invoke(IPC.MEMORY_GET),
    setUserMemoryEnabled: (enabled) => ipcRenderer.invoke(IPC.MEMORY_SET_ENABLED, enabled),
    addUserMemory: (text) => ipcRenderer.invoke(IPC.MEMORY_ADD, text),
    updateUserMemory: (id, text, shown) => ipcRenderer.invoke(IPC.MEMORY_UPDATE, id, text, shown),
    deleteUserMemory: (id, shown) => ipcRenderer.invoke(IPC.MEMORY_DELETE, id, shown),
    clearUserMemory: () => ipcRenderer.invoke(IPC.MEMORY_CLEAR),
    undoUserMemoryNote: (note) => ipcRenderer.invoke(IPC.MEMORY_UNDO, note),
    setUserMemoryBotSelf: (change) => ipcRenderer.invoke(IPC.MEMORY_SET_BOT_SELF, change),
    onUserMemoryChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, snapshot: UserMemorySnapshot) => cb(snapshot);
      ipcRenderer.on(IPC.MEMORY_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.MEMORY_CHANGED, handler);
    },
    getMemoryCurateModel: () => ipcRenderer.invoke(IPC.MEMORY_CURATE_GET_MODEL),
    proposeMemoryCuration: (request) => ipcRenderer.invoke(IPC.MEMORY_CURATE_PROPOSE, request),
    cancelMemoryCuration: () => ipcRenderer.invoke(IPC.MEMORY_CURATE_CANCEL),
    applyMemoryCuration: (proposalId, picks) => ipcRenderer.invoke(IPC.MEMORY_CURATE_APPLY, proposalId, picks),
    undoMemoryCuration: () => ipcRenderer.invoke(IPC.MEMORY_CURATE_UNDO),
    exportUserMemoryFile: () => ipcRenderer.invoke(IPC.MEMORY_EXPORT_FILE),
    importUserMemoryFile: () => ipcRenderer.invoke(IPC.MEMORY_IMPORT_FILE),
    listSkills: () => ipcRenderer.invoke(IPC.SKILLS_LIST),
    restoreBundledSkill: (change) => ipcRenderer.invoke(IPC.SKILLS_RESTORE_BUNDLED, change),
    setSkillEnabled: (name, enabled) => ipcRenderer.invoke(IPC.SKILLS_SET_ENABLED, name, enabled),
    pickSkillImport: (kind) => ipcRenderer.invoke(IPC.SKILLS_PICK_IMPORT, kind),
    inspectSkillImport: (source) => ipcRenderer.invoke(IPC.SKILLS_INSPECT, source),
    installSkills: (previewId, keys) => ipcRenderer.invoke(IPC.SKILLS_INSTALL, previewId, keys),
    discardSkillImport: (previewId) => ipcRenderer.invoke(IPC.SKILLS_DISCARD, previewId),
    readSkill: (name) => ipcRenderer.invoke(IPC.SKILLS_READ, name),
    saveSkill: (name, files) => ipcRenderer.invoke(IPC.SKILLS_SAVE, name, files),
    createSkill: (files) => ipcRenderer.invoke(IPC.SKILLS_CREATE, files),
    deleteSkill: (name) => ipcRenderer.invoke(IPC.SKILLS_DELETE, name),
    exportSkill: (name) => ipcRenderer.invoke(IPC.SKILLS_EXPORT, name),
    openSkillFolder: (name) => ipcRenderer.invoke(IPC.SKILLS_OPEN_FOLDER, name ?? ''),
    onSkillsChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, skills: AgentSkillView[]) => cb(skills);
      ipcRenderer.on(IPC.SKILLS_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.SKILLS_CHANGED, handler);
    },
    agentAccess: (request) => ipcRenderer.invoke(IPC.AGENT_ACCESS, request),
    listTrustedCommands: () => ipcRenderer.invoke(IPC.AGENT_TRUSTED_COMMANDS_LIST),
    removeTrustedCommand: (entry) => ipcRenderer.invoke(IPC.AGENT_TRUSTED_COMMANDS_REMOVE, { program: entry.program, verb: entry.verb }),
    clearTrustedCommands: () => ipcRenderer.invoke(IPC.AGENT_TRUSTED_COMMANDS_CLEAR),
    onTrustedCommandsChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, list: TrustedCommand[]) => cb(list);
      ipcRenderer.on(IPC.AGENT_TRUSTED_COMMANDS_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.AGENT_TRUSTED_COMMANDS_CHANGED, handler);
    },
    draftSkill: (request) => ipcRenderer.invoke(IPC.SKILLS_DRAFT, request),
    onSkillDraftProgress: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, progress: SkillDraftProgress) => cb(progress);
      ipcRenderer.on(IPC.SKILLS_DRAFT_PROGRESS, handler);
      return () => ipcRenderer.removeListener(IPC.SKILLS_DRAFT_PROGRESS, handler);
    },
    trySkill: (request) => ipcRenderer.invoke(IPC.SKILLS_TRY, request),
    consultLegal: (preview, providerUrl, previousAnswer) => ipcRenderer.invoke(IPC.LEGAL_CONSULT, preview, providerUrl, previousAnswer),
    cancelLegalConsultation: () => ipcRenderer.invoke(IPC.LEGAL_CONSULT_CANCEL),
    testSkill: (request) => ipcRenderer.invoke(IPC.SKILLS_TEST, request),
    cancelSkillDraft: () => ipcRenderer.invoke(IPC.SKILLS_DRAFT_CANCEL),
    getSkillDraftModel: () => ipcRenderer.invoke(IPC.SKILLS_DEFAULT_MODEL),
    checkSkillUpdates: () => ipcRenderer.invoke(IPC.SKILLS_CHECK_UPDATES),
    getWritingToolsModel: () => ipcRenderer.invoke(IPC.WRITING_TOOLS_GET_MODEL),
    runWritingTools: (request) => ipcRenderer.invoke(IPC.WRITING_TOOLS_RUN, request),
    cancelWritingTools: (id) => ipcRenderer.invoke(IPC.WRITING_TOOLS_CANCEL, id),
    suggestAiName: (request) => ipcRenderer.invoke(IPC.AI_NAME_SUGGEST, request),
    cancelAiName: (id) => ipcRenderer.invoke(IPC.AI_NAME_CANCEL, id),
    assistFlowEdit: (request) => ipcRenderer.invoke(IPC.FLOW_ASSIST_EDIT, request),
    assistFlowExplain: (request) => ipcRenderer.invoke(IPC.FLOW_ASSIST_EXPLAIN, request),
    assistFlowNames: (request) => ipcRenderer.invoke(IPC.FLOW_ASSIST_NAMES, request),
    assistFlowKeys: (request) => ipcRenderer.invoke(IPC.FLOW_ASSIST_KEYS, request),
    cancelFlowAssist: (id) => ipcRenderer.invoke(IPC.FLOW_ASSIST_CANCEL, id),
    onWritingToolsProgress: (cb) => {
      const handler = (_event: Electron.IpcRendererEvent, progress: WritingToolsProgress) => cb(progress);
      ipcRenderer.on(IPC.WRITING_TOOLS_PROGRESS, handler);
      return () => ipcRenderer.removeListener(IPC.WRITING_TOOLS_PROGRESS, handler);
    },
    runDocAssistant: (request) => ipcRenderer.invoke(IPC.DOC_ASSISTANT_RUN, request),
    cancelDocAssistant: (id) => ipcRenderer.invoke(IPC.DOC_ASSISTANT_CANCEL, id),
    onDocAssistantProgress: (cb) => {
      const handler = (_event: Electron.IpcRendererEvent, progress: DocAssistantProgress) => cb(progress);
      ipcRenderer.on(IPC.DOC_ASSISTANT_PROGRESS, handler);
      return () => ipcRenderer.removeListener(IPC.DOC_ASSISTANT_PROGRESS, handler);
    },
    runTranslate: (request) => ipcRenderer.invoke(IPC.TRANSLATE_RUN, request),
    cancelTranslate: (id) => ipcRenderer.invoke(IPC.TRANSLATE_CANCEL, id),
    onTranslateProgress: (cb) => {
      const handler = (_event: Electron.IpcRendererEvent, progress: TranslateProgress) => cb(progress);
      ipcRenderer.on(IPC.TRANSLATE_PROGRESS, handler);
      return () => ipcRenderer.removeListener(IPC.TRANSLATE_PROGRESS, handler);
    },
    translateConversation: (request) => ipcRenderer.invoke(IPC.TRANSLATE_CONVERSATION, request),
    cancelTranslateConversation: (id) => ipcRenderer.invoke(IPC.TRANSLATE_CONVERSATION_CANCEL, id),
    onTranslateConversationProgress: (cb) => {
      const handler = (_event: Electron.IpcRendererEvent, progress: ConversationTranslateProgress) => cb(progress);
      ipcRenderer.on(IPC.TRANSLATE_CONVERSATION_PROGRESS, handler);
      return () => ipcRenderer.removeListener(IPC.TRANSLATE_CONVERSATION_PROGRESS, handler);
    },
    setTurnTranslation: (request) => ipcRenderer.invoke(IPC.SET_TURN_TRANSLATION, request),
    getGeminiModels: () => ipcRenderer.invoke(IPC.GEMINI_MODEL_GET),
    setGeminiModel: (patch) => ipcRenderer.invoke(IPC.GEMINI_MODEL_SET, patch),
    refreshGeminiModels: () => ipcRenderer.invoke(IPC.GEMINI_MODEL_REFRESH),
    onGeminiModelsChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, state: GeminiModelState) => cb(state);
      ipcRenderer.on(IPC.GEMINI_MODEL_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.GEMINI_MODEL_CHANGED, handler);
    },
    getClaudeModels: () => ipcRenderer.invoke(IPC.CLAUDE_MODEL_GET),
    setClaudeModel: (patch) => ipcRenderer.invoke(IPC.CLAUDE_MODEL_SET, patch),
    refreshClaudeModels: () => ipcRenderer.invoke(IPC.CLAUDE_MODEL_REFRESH),
    onClaudeModelsChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, state: ClaudeModelState) => cb(state);
      ipcRenderer.on(IPC.CLAUDE_MODEL_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.CLAUDE_MODEL_CHANGED, handler);
    },
    getPerplexityModels: () => ipcRenderer.invoke(IPC.PERPLEXITY_MODEL_GET),
    setPerplexityModel: (patch) => ipcRenderer.invoke(IPC.PERPLEXITY_MODEL_SET, patch),
    refreshPerplexityModels: () => ipcRenderer.invoke(IPC.PERPLEXITY_MODEL_REFRESH),
    onPerplexityModelsChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, state: PerplexityModelState) => cb(state);
      ipcRenderer.on(IPC.PERPLEXITY_MODEL_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.PERPLEXITY_MODEL_CHANGED, handler);
    },
    getChatgptModels: () => ipcRenderer.invoke(IPC.CHATGPT_MODEL_GET),
    setChatgptModel: (patch) => ipcRenderer.invoke(IPC.CHATGPT_MODEL_SET, patch),
    refreshChatgptModels: () => ipcRenderer.invoke(IPC.CHATGPT_MODEL_REFRESH),
    onChatgptModelsChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, state: ChatgptModelState) => cb(state);
      ipcRenderer.on(IPC.CHATGPT_MODEL_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.CHATGPT_MODEL_CHANGED, handler);
    },

    getSecretHealth: () => ipcRenderer.invoke(IPC.GET_SECRET_HEALTH),
    deleteBrokenSecret: (target) => ipcRenderer.invoke(IPC.DELETE_BROKEN_SECRET, target),
    onSecretHealthChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, health: SecretHealth) => cb(health);
      ipcRenderer.on(IPC.SECRET_HEALTH_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.SECRET_HEALTH_CHANGED, handler);
    },

    getFileList: () => ipcRenderer.invoke(IPC.GET_FILE_LIST),
    searchFileList: (query) => ipcRenderer.invoke(IPC.SEARCH_FILE_LIST, query),
    getFileContent: (filePath) => ipcRenderer.invoke(IPC.GET_FILE_CONTENT, filePath),
    deleteFile: (filePath) => ipcRenderer.invoke(IPC.DELETE_FILE, filePath),
    deleteFiles: (filePaths) => ipcRenderer.invoke(IPC.DELETE_FILES, filePaths),
    deleteFilesPermanently: (filePaths) => ipcRenderer.invoke(IPC.DELETE_FILES_PERMANENTLY, filePaths),
    deleteAllFiles: () => ipcRenderer.invoke(IPC.DELETE_ALL_FILES),
    listTrash: () => ipcRenderer.invoke(IPC.TRASH_LIST),
    restoreFromTrash: (trashIds) => ipcRenderer.invoke(IPC.TRASH_RESTORE, trashIds),
    purgeTrash: (trashIds) => ipcRenderer.invoke(IPC.TRASH_PURGE, trashIds),
    onTrashChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, count: number) => cb(count);
      ipcRenderer.on(IPC.TRASH_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.TRASH_CHANGED, handler);
    },
    updateFileH1: (filePath, title) => ipcRenderer.invoke(IPC.UPDATE_FILE_H1, filePath, title),
    setConversationsPinned: (request) => ipcRenderer.invoke(IPC.CONVERSATION_SET_PINNED, request),
    setConversationMenuTarget: (target) => ipcRenderer.invoke(IPC.CONVERSATION_MENU_STATE, target),
    onConversationMenuCommand: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, event: ConversationMenuCommandEvent) => cb(event);
      ipcRenderer.on(IPC.CONVERSATION_MENU_COMMAND, handler);
      return () => ipcRenderer.removeListener(IPC.CONVERSATION_MENU_COMMAND, handler);
    },
    editTurnResponse: (request) => ipcRenderer.invoke(IPC.EDIT_TURN_RESPONSE, request),
    rewindConversation: (request) => ipcRenderer.invoke(IPC.REWIND_CONVERSATION, request),
    dropFailedTurn: (request) => ipcRenderer.invoke(IPC.DROP_FAILED_TURN, request),
    listConversationVersions: (filePath) => ipcRenderer.invoke(IPC.CONVERSATION_HISTORY_LIST, filePath),
    getConversationVersion: (filePath, vid) => ipcRenderer.invoke(IPC.CONVERSATION_HISTORY_GET, filePath, vid),
    restoreConversationVersion: (filePath, vid) => ipcRenderer.invoke(IPC.CONVERSATION_HISTORY_RESTORE, filePath, vid),
    deleteConversationVersion: (filePath, vid) => ipcRenderer.invoke(IPC.CONVERSATION_HISTORY_DELETE, filePath, vid),
    deleteConversationVersions: (filePath) => ipcRenderer.invoke(IPC.CONVERSATION_HISTORY_DELETE_ALL, filePath),
    keepConversationBeforeReload: (filePath, previous) => ipcRenderer.invoke(IPC.CONVERSATION_HISTORY_SNAPSHOT, filePath, previous),
    notionConnected: () => ipcRenderer.invoke(IPC.NOTION_CONNECTED),
    notionSearch: (query) => ipcRenderer.invoke(IPC.NOTION_SEARCH, query),
    notionBrowse: (cursor) => ipcRenderer.invoke(IPC.NOTION_BROWSE, cursor),
    notionImport: (input) => ipcRenderer.invoke(IPC.NOTION_IMPORT, input),
    notionStatus: (filePath) => ipcRenderer.invoke(IPC.NOTION_STATUS, filePath),
    notionPull: (filePath) => ipcRenderer.invoke(IPC.NOTION_PULL, filePath),
    notionPush: (filePath, ids, title) => ipcRenderer.invoke(IPC.NOTION_PUSH, filePath, ids, title),
    notionResolve: (filePath, key, choice) => ipcRenderer.invoke(IPC.NOTION_RESOLVE, filePath, key, choice),
    notionRevert: (filePath, id) => ipcRenderer.invoke(IPC.NOTION_REVERT, filePath, id),
    ytdlToolsGet: () => ipcRenderer.invoke(IPC.YTDL_TOOLS_GET),
    ytdlToolsInstall: () => ipcRenderer.invoke(IPC.YTDL_TOOLS_INSTALL),
    ytdlToolsCheckUpdate: () => ipcRenderer.invoke(IPC.YTDL_TOOLS_CHECK_UPDATE),
    ytdlToolsRemove: () => ipcRenderer.invoke(IPC.YTDL_TOOLS_REMOVE),
    ytdlToolsSetCustom: (paths) => ipcRenderer.invoke(IPC.YTDL_TOOLS_SET_CUSTOM, paths),
    ytdlToolsSetNightly: (on) => ipcRenderer.invoke(IPC.YTDL_TOOLS_SET_NIGHTLY, on),
    onYtdlToolsState: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, state: YtdlToolsState) => cb(state);
      ipcRenderer.on(IPC.YTDL_TOOLS_STATE, handler);
      return () => ipcRenderer.removeListener(IPC.YTDL_TOOLS_STATE, handler);
    },
    managedToolsGet: () => ipcRenderer.invoke(IPC.MANAGED_TOOLS_GET),
    managedToolsInstall: (id) => ipcRenderer.invoke(IPC.MANAGED_TOOLS_INSTALL, id),
    managedToolsCheckUpdate: (id) => ipcRenderer.invoke(IPC.MANAGED_TOOLS_CHECK_UPDATE, id),
    managedToolsRemove: (id) => ipcRenderer.invoke(IPC.MANAGED_TOOLS_REMOVE, id),
    managedToolsSetCustom: (id, file) => ipcRenderer.invoke(IPC.MANAGED_TOOLS_SET_CUSTOM, id, file),
    onManagedToolState: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, state: ManagedToolState) => cb(state);
      ipcRenderer.on(IPC.MANAGED_TOOLS_STATE, handler);
      return () => ipcRenderer.removeListener(IPC.MANAGED_TOOLS_STATE, handler);
    },
    getDownloadsKeep: () => ipcRenderer.invoke(IPC.DOWNLOADS_KEEP_GET),
    setDownloadsKeep: (choice) => ipcRenderer.invoke(IPC.DOWNLOADS_KEEP_SET, choice),
    getBotDownloadCap: () => ipcRenderer.invoke(IPC.BOT_DOWNLOAD_CAP_GET),
    setBotDownloadCap: (choice) => ipcRenderer.invoke(IPC.BOT_DOWNLOAD_CAP_SET, choice),
    getBotUserDownloadCaps: () => ipcRenderer.invoke(IPC.BOT_USER_DOWNLOAD_CAPS_GET),
    setBotUserDownloadCap: (request) => ipcRenderer.invoke(IPC.BOT_USER_DOWNLOAD_CAP_SET, request),
    startConversation: (prompt) => ipcRenderer.invoke(IPC.START_CONVERSATION, prompt),
    importConversations: (filePaths) => ipcRenderer.invoke(IPC.IMPORT_CONVERSATIONS, filePaths),
    startFileDrag: (filePaths) => ipcRenderer.send(IPC.START_FILE_DRAG, filePaths),
    moveConversations: (filePaths, folder) => ipcRenderer.invoke(IPC.CONVERSATION_MOVE, filePaths, folder),
    onConversationMoved: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, event: ConversationMovedEvent) => cb(event);
      ipcRenderer.on(IPC.CONVERSATION_MOVED, handler);
      return () => ipcRenderer.removeListener(IPC.CONVERSATION_MOVED, handler);
    },
    listFolders: () => ipcRenderer.invoke(IPC.FOLDER_LIST),
    createFolder: (name, options) => ipcRenderer.invoke(IPC.FOLDER_CREATE, name, options),
    renameFolder: (from, to) => ipcRenderer.invoke(IPC.FOLDER_RENAME, from, to),
    deleteFolder: (name) => ipcRenderer.invoke(IPC.FOLDER_DELETE, name),
    onFolderListChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, folders: ConversationFolder[]) => cb(folders);
      ipcRenderer.on(IPC.FOLDER_LIST_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.FOLDER_LIST_CHANGED, handler);
    },

    getHotkey: () => ipcRenderer.invoke(IPC.GET_HOTKEY),
    updateHotkey: (hotkey) => ipcRenderer.invoke(IPC.UPDATE_HOTKEY, hotkey),
    getRegionHotkey: () => ipcRenderer.invoke(IPC.GET_REGION_HOTKEY),
    updateRegionHotkey: (hotkey) => ipcRenderer.invoke(IPC.UPDATE_REGION_HOTKEY, hotkey),
    takeRegionCapture: () => ipcRenderer.invoke(IPC.REGION_CAPTURE_TAKE),
    onRegionCaptureReady: (cb) => {
      const handler = () => cb();
      ipcRenderer.on(IPC.REGION_CAPTURE_READY, handler);
      return () => ipcRenderer.removeListener(IPC.REGION_CAPTURE_READY, handler);
    },
    setHotkeyPaused: (paused) => ipcRenderer.invoke(IPC.SET_HOTKEY_PAUSED, paused),
    getShortcuts: () => ipcRenderer.invoke(IPC.GET_SHORTCUTS),
    updateShortcuts: (changes) => ipcRenderer.invoke(IPC.UPDATE_SHORTCUTS, changes),
    getAiUrl: () => ipcRenderer.invoke(IPC.GET_AI_URL),
    updateAiUrl: (url) => ipcRenderer.invoke(IPC.UPDATE_AI_URL, url),
    onAiUrlChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, url: string, mine?: boolean) => cb(url, mine);
      ipcRenderer.on(IPC.AI_URL_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.AI_URL_CHANGED, handler);
    },
    onSettingsChanged: (cb) => {
      const handler = () => cb();
      ipcRenderer.on(IPC.SETTINGS_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.SETTINGS_CHANGED, handler);
    },
    getHiddenSources: () => ipcRenderer.invoke(IPC.GET_HIDDEN_SOURCES),
    updateHiddenSources: (next) => ipcRenderer.invoke(IPC.UPDATE_HIDDEN_SOURCES, next),

    getLanguageList: () => ipcRenderer.invoke(IPC.GET_LANGUAGE_LIST),
    getLanguageContent: (lang) => ipcRenderer.invoke(IPC.GET_LANGUAGE_CONTENT, lang),
    openLanguagesFolder: () => ipcRenderer.invoke(IPC.OPEN_LANGUAGES_FOLDER),
    getCurrentLocale: () => ipcRenderer.invoke(IPC.GET_CURRENT_LOCALE),
    setLocaleAuto: (lang) => ipcRenderer.invoke(IPC.SET_LOCALE_AUTO, lang),

    checkForUpdates: () => ipcRenderer.invoke(IPC.UPDATE_CHECK),
    installUpdate: () => ipcRenderer.invoke(IPC.UPDATE_INSTALL),
    getUpdateSource: () => ipcRenderer.invoke(IPC.GET_UPDATE_SOURCE),
    onUpdateAvailable: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, payload: UpdateAvailablePayload) => cb(payload);
      ipcRenderer.on(IPC.UPDATE_AVAILABLE, handler);
      return () => ipcRenderer.removeListener(IPC.UPDATE_AVAILABLE, handler);
    },
    onUpdateDownloaded: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, payload: UpdateAvailablePayload) => cb(payload);
      ipcRenderer.on(IPC.UPDATE_DOWNLOADED, handler);
      return () => ipcRenderer.removeListener(IPC.UPDATE_DOWNLOADED, handler);
    },
    onUpdateNotAvailable: (cb) => {
      const handler = () => cb();
      ipcRenderer.on(IPC.UPDATE_NOT_AVAILABLE, handler);
      return () => ipcRenderer.removeListener(IPC.UPDATE_NOT_AVAILABLE, handler);
    },
    onUpdateError: (cb) => {
      const handler = () => cb();
      ipcRenderer.on(IPC.UPDATE_ERROR, handler);
      return () => ipcRenderer.removeListener(IPC.UPDATE_ERROR, handler);
    },
    openExternalUrl: (url) => ipcRenderer.invoke(IPC.OPEN_EXTERNAL_URL, url),
    getAppVersion: () => ipcRenderer.invoke(IPC.GET_APP_VERSION),
    getAppIconDataUrl: () => ipcRenderer.invoke(IPC.GET_APP_ICON_DATA_URL),

    getSyncSystemLanguageToModel: () => ipcRenderer.invoke(IPC.GET_SYNC_SYSTEM_LANGUAGE_TO_MODEL),
    updateSyncSystemLanguageToModel: (enabled) => ipcRenderer.invoke(IPC.UPDATE_SYNC_SYSTEM_LANGUAGE_TO_MODEL, enabled),
    getOneShotTemporaryChat: () => ipcRenderer.invoke(IPC.GET_ONE_SHOT_TEMPORARY_CHAT),
    updateOneShotTemporaryChat: (enabled) => ipcRenderer.invoke(IPC.UPDATE_ONE_SHOT_TEMPORARY_CHAT, enabled),
    getProviderFallback: () => ipcRenderer.invoke(IPC.GET_PROVIDER_FALLBACK),
    updateProviderFallback: (enabled) => ipcRenderer.invoke(IPC.UPDATE_PROVIDER_FALLBACK, enabled),
    getNotifyOnComplete: () => ipcRenderer.invoke(IPC.GET_NOTIFY_ON_COMPLETE),
    updateNotifyOnComplete: (enabled) => ipcRenderer.invoke(IPC.UPDATE_NOTIFY_ON_COMPLETE, enabled),
    getNotifyEvents: () => ipcRenderer.invoke(IPC.GET_NOTIFY_EVENTS),
    updateNotifyEvents: (prefs) => ipcRenderer.invoke(IPC.UPDATE_NOTIFY_EVENTS, prefs),
    getNotifyRefused: () => ipcRenderer.invoke(IPC.GET_NOTIFY_REFUSED),
    openNotifySystemSettings: () => ipcRenderer.invoke(IPC.OPEN_NOTIFY_SYSTEM_SETTINGS),
    getPromptPreferences: () => ipcRenderer.invoke(IPC.GET_PROMPT_PREFERENCES),
    getLinkAnalysisPreferences: () => ipcRenderer.invoke(IPC.GET_LINK_ANALYSIS_PREFERENCES),
    updateLinkAnalysisPreferences: (prefs) => ipcRenderer.invoke(IPC.UPDATE_LINK_ANALYSIS_PREFERENCES, prefs),
    generatePromptDraft: (request) => ipcRenderer.invoke(IPC.PROMPT_AUTHOR_GENERATE, request),
    cancelPromptDraft: (id) => ipcRenderer.invoke(IPC.PROMPT_AUTHOR_CANCEL, id),
    updatePromptPreferences: (prefs) => ipcRenderer.invoke(IPC.UPDATE_PROMPT_PREFERENCES, prefs),
    getYoutubePrompt: () => ipcRenderer.invoke(IPC.GET_YOUTUBE_PROMPT),
    updateYoutubePrompt: (prompt) => ipcRenderer.invoke(IPC.UPDATE_YOUTUBE_PROMPT, prompt),
    getStoryStyle: () => ipcRenderer.invoke(IPC.GET_STORY_STYLE),
    updateStoryStyle: (style) => ipcRenderer.invoke(IPC.UPDATE_STORY_STYLE, style),
    getResponseTimeout: () => ipcRenderer.invoke(IPC.GET_RESPONSE_TIMEOUT),
    updateResponseTimeout: (ms) => ipcRenderer.invoke(IPC.UPDATE_RESPONSE_TIMEOUT, ms),
    resetSettings: () => ipcRenderer.invoke(IPC.RESET_SETTINGS),

    triggerPromptWithOptions: (options) => ipcRenderer.invoke(IPC.TRIGGER_PROMPT_WITH_OPTIONS, options),
    stopChatSend: (sendId) => ipcRenderer.invoke(IPC.CHAT_STOP_SEND, sendId),
    cancelQueueTask: (taskId) => ipcRenderer.invoke(IPC.CANCEL_QUEUE_TASK, taskId),
    forceSkipActiveTask: (taskId) => ipcRenderer.invoke(IPC.FORCE_SKIP_ACTIVE_TASK, taskId),
    setCurrentLocale: (lang) => ipcRenderer.invoke(IPC.SET_CURRENT_LOCALE, lang),

    copyTextToClipboard: (text) => ipcRenderer.invoke(IPC.COPY_TEXT_TO_CLIPBOARD, text),
    stashAttachmentBytes: (request) => ipcRenderer.invoke(IPC.ATTACHMENT_STASH_BYTES, request),
    attachmentFromClipboard: () => ipcRenderer.invoke(IPC.ATTACHMENT_FROM_CLIPBOARD),
    attachmentsLeft: (paths) => ipcRenderer.invoke(IPC.ATTACHMENTS_LEFT, paths),
    clipboardPastePaths: () => ipcRenderer.invoke(IPC.CLIPBOARD_PASTE_PATHS),
    getPathForFile,
    showInFolder: (filePath) => ipcRenderer.invoke(IPC.SHOW_IN_FOLDER, filePath),
    exportConversationMarkdown: (filePath) => ipcRenderer.invoke(IPC.EXPORT_CONVERSATION_MARKDOWN, filePath),
    openPath: (filePath) => ipcRenderer.invoke(IPC.OPEN_PATH, filePath),
    openFileWith: (filePath) => ipcRenderer.invoke(IPC.OPEN_FILE_WITH, filePath),
    turnFileAction: (action, filePath) => ipcRenderer.invoke(IPC.TURN_FILE_ACTION, action, filePath),
    copyFilesToClipboard: (filePaths) => ipcRenderer.invoke(IPC.COPY_FILES_TO_CLIPBOARD, filePaths),
    openConfigDir: () => ipcRenderer.invoke(IPC.OPEN_CONFIG_DIR),
    openLogDir: () => ipcRenderer.invoke(IPC.OPEN_LOG_DIR),
    getLogHistory: (request) => ipcRenderer.invoke(IPC.LOG_HISTORY, request),
    openThirdPartyLicenses: () => ipcRenderer.invoke(IPC.OPEN_THIRD_PARTY_LICENSES),
    backupGetCategories: () => ipcRenderer.invoke(IPC.BACKUP_CATEGORIES),
    backupExport: (categories, namePrefix) => ipcRenderer.invoke(IPC.BACKUP_EXPORT, categories, namePrefix),
    backupInspect: (zipPath) => ipcRenderer.invoke(IPC.BACKUP_INSPECT, zipPath),
    backupImport: (zipPath, categories) => ipcRenderer.invoke(IPC.BACKUP_IMPORT, zipPath, categories),
    restorePointList: () => ipcRenderer.invoke(IPC.RESTORE_POINT_LIST),
    restorePointApply: (id) => ipcRenderer.invoke(IPC.RESTORE_POINT_APPLY, id),
    restorePointDelete: (id) => ipcRenderer.invoke(IPC.RESTORE_POINT_DELETE, id),
    onRestorePointsChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, points: RestorePointInfo[]) => cb(points);
      ipcRenderer.on(IPC.RESTORE_POINTS_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.RESTORE_POINTS_CHANGED, handler);
    },
    selectPath: (request) => ipcRenderer.invoke(IPC.SELECT_PATH, request),
    captureMarkdownDocument: (request) => ipcRenderer.invoke(IPC.CAPTURE_MARKDOWN_IMAGE, request),
    batchCaptureStart: (format, items) => ipcRenderer.invoke(IPC.BATCH_CAPTURE_START, format, items),
    batchCaptureStop: () => ipcRenderer.invoke(IPC.BATCH_CAPTURE_STOP),
    onBatchCaptureProgress: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, progress: BatchCaptureProgress) => cb(progress);
      ipcRenderer.on(IPC.BATCH_CAPTURE_PROGRESS, handler);
      return () => ipcRenderer.removeListener(IPC.BATCH_CAPTURE_PROGRESS, handler);
    },
    exportFilesZip: (filePaths) => ipcRenderer.invoke(IPC.EXPORT_FILES_ZIP, filePaths),
    getShareSettings: () => ipcRenderer.invoke(IPC.GET_SHARE_SETTINGS),
    updateShareSettings: (patch) => ipcRenderer.invoke(IPC.UPDATE_SHARE_SETTINGS, patch),
    shareCreateLink: (request) => ipcRenderer.invoke(IPC.SHARE_CREATE_LINK, request),
    shareRevokeLink: (deleteUrl) => ipcRenderer.invoke(IPC.SHARE_REVOKE_LINK, deleteUrl),

    getTelegramSettings: () => ipcRenderer.invoke(IPC.GET_TELEGRAM_SETTINGS),
    updateTelegramEnabled: (enabled) => ipcRenderer.invoke(IPC.UPDATE_TELEGRAM_ENABLED, enabled),
    updateTelegramBotToken: (token) => ipcRenderer.invoke(IPC.UPDATE_TELEGRAM_BOT_TOKEN, token),
    updateTelegramLargeUpload: (input) => ipcRenderer.invoke(IPC.UPDATE_TELEGRAM_LARGE_UPLOAD, input),
    clearTelegramLargeUpload: () => ipcRenderer.invoke(IPC.CLEAR_TELEGRAM_LARGE_UPLOAD),
    testTelegramLargeUpload: (input) => ipcRenderer.invoke(IPC.TEST_TELEGRAM_LARGE_UPLOAD, input),
    updateTelegramAllowGroupCommands: (enabled) => ipcRenderer.invoke(IPC.UPDATE_TELEGRAM_ALLOW_GROUP_COMMANDS, enabled),
    updateTelegramReplaceLinkMessage: (enabled) => ipcRenderer.invoke(IPC.UPDATE_TELEGRAM_REPLACE_LINK_MESSAGE, enabled),
    getBotProviderCommands: () => ipcRenderer.invoke(IPC.GET_BOT_PROVIDER_COMMANDS),
    updateBotProviderCommands: (commands) => ipcRenderer.invoke(IPC.UPDATE_BOT_PROVIDER_COMMANDS, commands),
    getBotBuiltinCommands: () => ipcRenderer.invoke(IPC.GET_BOT_BUILTIN_COMMANDS),
    updateBotBuiltinCommands: (commands) => ipcRenderer.invoke(IPC.UPDATE_BOT_BUILTIN_COMMANDS, commands),
    getBotByokCommands: () => ipcRenderer.invoke(IPC.GET_BOT_BYOK_COMMANDS),
    updateBotByokCommand: (id, enabled) => ipcRenderer.invoke(IPC.UPDATE_BOT_BYOK_COMMANDS, id, enabled),
    updateTelegramLlmDirect: (config) => ipcRenderer.invoke(IPC.UPDATE_TELEGRAM_LLM_DIRECT, config),
    generateTelegramPairingCode: () => ipcRenderer.invoke(IPC.GENERATE_TELEGRAM_PAIRING_CODE),
    revokeTelegramPairingCode: (code) => ipcRenderer.invoke(IPC.REVOKE_TELEGRAM_PAIRING_CODE, code),
    unpairTelegramUser: (userId) => ipcRenderer.invoke(IPC.UNPAIR_TELEGRAM_USER, userId),
    forgetTelegramChannel: (chatId) => ipcRenderer.invoke(IPC.FORGET_TELEGRAM_CHANNEL, chatId),

    getLineSettings: () => ipcRenderer.invoke(IPC.GET_LINE_SETTINGS),
    listLineChats: (account?: string) => ipcRenderer.invoke(IPC.LIST_LINE_CHATS, account),
    listLineSelfTargets: (account?: string) => ipcRenderer.invoke(IPC.LIST_LINE_SELF_TARGETS, account),
    lineImageRelays: (update) => update
      ? ipcRenderer.invoke(IPC.LINE_IMAGE_RELAYS, update)
      : ipcRenderer.invoke(IPC.LINE_IMAGE_RELAYS),
    listLineAccounts: (written?: string) => ipcRenderer.invoke(IPC.LINE_ACCOUNTS_LIST, written),
    labelLineAccount: (id, label) => ipcRenderer.invoke(IPC.LINE_ACCOUNTS_LABEL, id, label),
    logoutLineAccount: (id, history) => ipcRenderer.invoke(IPC.LINE_ACCOUNTS_LOGOUT, id, history),
    setLineAccountScope: (scope) => ipcRenderer.invoke(IPC.LINE_ACCOUNTS_SCOPE, scope),
    syncLineAccounts: (id) => ipcRenderer.invoke(IPC.LINE_ACCOUNTS_SYNC, id),
    setLineAccountBot: (id, on) => ipcRenderer.invoke(IPC.LINE_ACCOUNTS_BOT, id, on),
    setLineAccountRelogin: (id, on) => ipcRenderer.invoke(IPC.LINE_ACCOUNTS_RELOGIN, id, on),
    setLinePcInUse: (on) => ipcRenderer.invoke(IPC.LINE_ACCOUNTS_PC, on),
    getLinePcInUse: () => ipcRenderer.invoke(IPC.LINE_PC_IN_USE),
    onLinePcInUse: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, inUse: boolean) => cb(inUse);
      ipcRenderer.on(IPC.LINE_PC_IN_USE_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.LINE_PC_IN_USE_CHANGED, handler);
    },
    startLineLogin: (start) => ipcRenderer.invoke(IPC.LINE_LOGIN_START, start),
    pollLineLogin: (session) => ipcRenderer.invoke(IPC.LINE_LOGIN_POLL, session),
    cancelLineLogin: (session) => ipcRenderer.invoke(IPC.LINE_LOGIN_CANCEL, session),
    updateLineEnabled: (enabled) => ipcRenderer.invoke(IPC.UPDATE_LINE_ENABLED, enabled),
    updateLineCredentials: (creds) => ipcRenderer.invoke(IPC.UPDATE_LINE_CREDENTIALS, creds),
    updateLinePort: (port) => ipcRenderer.invoke(IPC.UPDATE_LINE_PORT, port),
    updateLineLlmDirect: (config) => ipcRenderer.invoke(IPC.UPDATE_LINE_LLM_DIRECT, config),
    generateLinePairingCode: () => ipcRenderer.invoke(IPC.GENERATE_LINE_PAIRING_CODE),
    revokeLinePairingCode: (code) => ipcRenderer.invoke(IPC.REVOKE_LINE_PAIRING_CODE, code),
    unpairLineUser: (userId) => ipcRenderer.invoke(IPC.UNPAIR_LINE_USER, userId),
    refreshLineAccount: () => ipcRenderer.invoke(IPC.REFRESH_LINE_ACCOUNT),
    getSocketBotSettings: (platform) => ipcRenderer.invoke(IPC.SOCKET_BOT_GET_SETTINGS, platform),
    updateSocketBotEnabled: (platform, enabled) => ipcRenderer.invoke(IPC.SOCKET_BOT_UPDATE_ENABLED, platform, enabled),
    updateSocketBotSecrets: (platform, secrets) => ipcRenderer.invoke(IPC.SOCKET_BOT_UPDATE_SECRETS, platform, secrets),
    updateSocketBotLlmDirect: (platform, config) => ipcRenderer.invoke(IPC.SOCKET_BOT_UPDATE_LLM_DIRECT, platform, config),
    generateSocketBotPairingCode: (platform) => ipcRenderer.invoke(IPC.SOCKET_BOT_GENERATE_PAIRING_CODE, platform),
    revokeSocketBotPairingCode: (platform, code) => ipcRenderer.invoke(IPC.SOCKET_BOT_REVOKE_PAIRING_CODE, platform, code),
    unpairSocketBotUser: (platform, userId) => ipcRenderer.invoke(IPC.SOCKET_BOT_UNPAIR_USER, platform, userId),
    reconnectBot: (platform) => ipcRenderer.invoke(IPC.BOT_RECONNECT, platform),
    setBotPermissions: (request) => ipcRenderer.invoke(IPC.BOT_SET_PERMISSIONS, request),
    setBotDefaultGrants: (request) => ipcRenderer.invoke(IPC.BOT_SET_DEFAULT_GRANTS, request),
    setBotGroupPermissions: (request) => ipcRenderer.invoke(IPC.BOT_SET_GROUP_PERMISSIONS, request),
    setBotBlocked: (request) => ipcRenderer.invoke(IPC.BOT_SET_BLOCKED, request),
    approveBotPairingRequest: (request) => ipcRenderer.invoke(IPC.BOT_APPROVE_PAIRING_REQUEST, request),
    getBotAudience: (platform) => ipcRenderer.invoke(IPC.BOT_GET_AUDIENCE, platform),

    getDataKeyStatus: (name) => ipcRenderer.invoke(IPC.GET_DATA_KEY_STATUS, name),
    updateDataKey: (name, value) => ipcRenderer.invoke(IPC.UPDATE_DATA_KEY, name, value),
    listCalendars: () => ipcRenderer.invoke(IPC.CALENDAR_LIST),
    saveCalendar: (request) => ipcRenderer.invoke(IPC.CALENDAR_SAVE, request),
    removeCalendar: (id) => ipcRenderer.invoke(IPC.CALENDAR_REMOVE, id),
    testCalendar: (request) => ipcRenderer.invoke(IPC.CALENDAR_TEST, request),
    listCalDav: () => ipcRenderer.invoke(IPC.CALDAV_LIST),
    saveCalDav: (input) => ipcRenderer.invoke(IPC.CALDAV_SAVE, input),
    removeCalDav: (id) => ipcRenderer.invoke(IPC.CALDAV_REMOVE, id),
    refreshCalDav: (id) => ipcRenderer.invoke(IPC.CALDAV_REFRESH, id),
    getEmailSettings: () => ipcRenderer.invoke(IPC.GET_EMAIL_SETTINGS),
    updateEmailCredentials: (creds) => ipcRenderer.invoke(IPC.UPDATE_EMAIL_CREDENTIALS, creds),
    removeMailAccount: (id) => ipcRenderer.invoke(IPC.REMOVE_MAIL_ACCOUNT, id),
    setDefaultMailAccount: (id) => ipcRenderer.invoke(IPC.SET_DEFAULT_MAIL_ACCOUNT, id),
    signInMicrosoftMail: (id) => ipcRenderer.invoke(IPC.MAIL_MICROSOFT_SIGN_IN, id),
    cancelMicrosoftMail: () => ipcRenderer.invoke(IPC.MAIL_MICROSOFT_CANCEL),

    getByokSettings: () => ipcRenderer.invoke(IPC.BYOK_GET_SETTINGS),
    onByokChanged: (cb) => {
      const handler = () => cb();
      ipcRenderer.on(IPC.BYOK_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.BYOK_CHANGED, handler);
    },
    saveByokInstance: (req) => ipcRenderer.invoke(IPC.BYOK_SAVE_INSTANCE, req),
    deleteByokInstance: (id) => ipcRenderer.invoke(IPC.BYOK_DELETE_INSTANCE, id),
    listByokModels: (req) => ipcRenderer.invoke(IPC.BYOK_LIST_MODELS, req),
    testByokInstance: (req) => ipcRenderer.invoke(IPC.BYOK_TEST_INSTANCE, req),
    testByokKeys: (ids) => ipcRenderer.invoke(IPC.BYOK_TEST_KEYS, ids),
    saveByokGroup: (req) => ipcRenderer.invoke(IPC.BYOK_SAVE_GROUP, req),
    deleteByokGroup: (id) => ipcRenderer.invoke(IPC.BYOK_DELETE_GROUP, id),
    getMcpServers: () => ipcRenderer.invoke(IPC.MCP_LIST_SERVERS),
    saveMcpServer: (req) => ipcRenderer.invoke(IPC.MCP_SAVE_SERVER, req),
    deleteMcpServer: (id) => ipcRenderer.invoke(IPC.MCP_DELETE_SERVER, id),
    connectMcpServer: (id) => ipcRenderer.invoke(IPC.MCP_CONNECT_SERVER, id),
    disconnectMcpServer: (id) => ipcRenderer.invoke(IPC.MCP_DISCONNECT_SERVER, id),
    askBeforeMcpWrites: (id) => ipcRenderer.invoke(IPC.MCP_ASK_BEFORE_WRITES, id),
    setBuiltinConnectorEnabled: (id, enabled) => ipcRenderer.invoke(IPC.MCP_SET_BUILTIN_ENABLED, id, enabled),
    getMcpFlowTools: (req) => ipcRenderer.invoke(IPC.MCP_FLOW_TOOLS, req),
    onMcpServerStatus: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, servers: McpServerView[]) => cb(servers);
      ipcRenderer.on(IPC.MCP_SERVER_STATUS, handler);
      return () => ipcRenderer.removeListener(IPC.MCP_SERVER_STATUS, handler);
    },

    getTempChatMode: () => ipcRenderer.invoke(IPC.TEMP_CHAT_GET_MODE),
    setTempChatMode: (enabled) => ipcRenderer.invoke(IPC.TEMP_CHAT_SET_MODE, enabled),
    onTempChatModeChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, enabled: boolean) => cb(enabled);
      ipcRenderer.on(IPC.TEMP_CHAT_MODE_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.TEMP_CHAT_MODE_CHANGED, handler);
    },
    onTempChatResult: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, payload: TempChatResult) => cb(payload);
      ipcRenderer.on(IPC.TEMP_CHAT_RESULT, handler);
      return () => ipcRenderer.removeListener(IPC.TEMP_CHAT_RESULT, handler);
    },

    getMetrics: () => ipcRenderer.invoke(IPC.METRICS_GET),
    getConversationTokenStats: () => ipcRenderer.invoke(IPC.METRICS_CONVERSATION_TOKENS),
    resetMetrics: () => ipcRenderer.invoke(IPC.METRICS_RESET),
    getMetricsEnabled: () => ipcRenderer.invoke(IPC.GET_METRICS_ENABLED),
    updateMetricsEnabled: (enabled) => ipcRenderer.invoke(IPC.UPDATE_METRICS_ENABLED, enabled),
    onMetricsChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, snapshot: MetricsSnapshot) => cb(snapshot);
      ipcRenderer.on(IPC.METRICS_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.METRICS_CHANGED, handler);
    },
    getFlowMetrics: () => ipcRenderer.invoke(IPC.FLOW_METRICS_GET),
    getFlowHabit: (flowId) => ipcRenderer.invoke(IPC.FLOW_HABIT_GET, flowId),
    dismissFlowHabit: (flowId) => ipcRenderer.invoke(IPC.FLOW_HABIT_DISMISS, flowId),
    onFlowMetricsChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, snapshot: FlowMetricsSnapshot) => cb(snapshot);
      ipcRenderer.on(IPC.FLOW_METRICS_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.FLOW_METRICS_CHANGED, handler);
    },

    getCloseToTray: () => ipcRenderer.invoke(IPC.GET_CLOSE_TO_TRAY),
    updateCloseToTray: (enabled) => ipcRenderer.invoke(IPC.UPDATE_CLOSE_TO_TRAY, enabled),

    getLaunchAtStartup: () => ipcRenderer.invoke(IPC.GET_LAUNCH_AT_STARTUP),
    updateLaunchAtStartup: (enabled) => ipcRenderer.invoke(IPC.UPDATE_LAUNCH_AT_STARTUP, enabled),

    onNavigateSettings: (cb) => {
      const handler = (_event: unknown, category?: unknown) => cb(typeof category === 'string' ? category : undefined);
      ipcRenderer.on(IPC.NAVIGATE_SETTINGS, handler);
      return () => ipcRenderer.removeListener(IPC.NAVIGATE_SETTINGS, handler);
    },

    isWindowMaximized: () => ipcRenderer.invoke(IPC.WINDOW_IS_MAXIMIZED),
    onWindowMaximizedChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, maximized: boolean) => cb(maximized);
      ipcRenderer.on(IPC.WINDOW_MAXIMIZED_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.WINDOW_MAXIMIZED_CHANGED, handler);
    },
    onTrackpadGesture: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, event: TrackpadGestureEvent) => cb(event);
      ipcRenderer.on(IPC.TRACKPAD_GESTURE, handler);
      return () => ipcRenderer.removeListener(IPC.TRACKPAD_GESTURE, handler);
    },

    onShowCloseDialog: (cb) => {
      const handler = () => cb();
      ipcRenderer.on(IPC.SHOW_CLOSE_DIALOG, handler);
      return () => ipcRenderer.removeListener(IPC.SHOW_CLOSE_DIALOG, handler);
    },
    respondCloseDialog: (action, remember) => {
      ipcRenderer.send(IPC.RESPOND_CLOSE_DIALOG, action, remember);
    },
    onAgentConfirm: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, payload: AgentConfirmPayload) => cb(payload);
      ipcRenderer.on(IPC.AGENT_CONFIRM_SHOW, handler);
      return () => ipcRenderer.removeListener(IPC.AGENT_CONFIRM_SHOW, handler);
    },
    onAgentConfirmDismiss: (cb: (id: string, answered: boolean) => void) => {
      const handler = (_e: unknown, id: string, answered: boolean): void => cb(id, answered);
      ipcRenderer.on(IPC.AGENT_CONFIRM_DISMISS, handler);
      return () => ipcRenderer.removeListener(IPC.AGENT_CONFIRM_DISMISS, handler);
    },
    respondAgentConfirm: (id, choice, answer) => ipcRenderer.invoke(IPC.AGENT_CONFIRM_RESPOND, id, choice, answer),
    previewAgentConfirm: (id, answer) => ipcRenderer.invoke(IPC.AGENT_CONFIRM_PREVIEW, id, answer),
    readWidget: (query) => ipcRenderer.invoke(IPC.WIDGET_READ, query),

    onNotifyOnCompleteChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, enabled: boolean) => cb(enabled);
      ipcRenderer.on(IPC.NOTIFY_ON_COMPLETE_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.NOTIFY_ON_COMPLETE_CHANGED, handler);
    },
    onNotifyRefusedChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, refused: boolean) => cb(refused);
      ipcRenderer.on(IPC.NOTIFY_REFUSED_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.NOTIFY_REFUSED_CHANGED, handler);
    },
    onLaunchAtStartupChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, enabled: boolean) => cb(enabled);
      ipcRenderer.on(IPC.LAUNCH_AT_STARTUP_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.LAUNCH_AT_STARTUP_CHANGED, handler);
    },
    onCloseToTrayChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, enabled: boolean) => cb(enabled);
      ipcRenderer.on(IPC.CLOSE_TO_TRAY_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.CLOSE_TO_TRAY_CHANGED, handler);
    },

    getTheme: () => ipcRenderer.invoke(IPC.GET_THEME),
    updateTheme: (theme) => ipcRenderer.invoke(IPC.UPDATE_THEME, theme),
    getBackdropMotion: () => ipcRenderer.invoke(IPC.GET_BACKDROP_MOTION),
    updateBackdropMotion: (moves) => ipcRenderer.invoke(IPC.UPDATE_BACKDROP_MOTION, moves),

    getLayoutMode: () => ipcRenderer.invoke(IPC.GET_LAYOUT_MODE),
    updateLayoutMode: (mode) => ipcRenderer.invoke(IPC.UPDATE_LAYOUT_MODE, mode),
    getShowTokenUsage: () => ipcRenderer.invoke(IPC.GET_SHOW_TOKEN_USAGE),
    updateShowTokenUsage: (show) => ipcRenderer.invoke(IPC.UPDATE_SHOW_TOKEN_USAGE, show),
    getShowRecap: () => ipcRenderer.invoke(IPC.GET_SHOW_RECAP),
    updateShowRecap: (show) => ipcRenderer.invoke(IPC.UPDATE_SHOW_RECAP, show),
    getLinkRecognition: () => ipcRenderer.invoke(IPC.GET_LINK_RECOGNITION),
    setLinkRecognition: (group, on) => ipcRenderer.invoke(IPC.SET_LINK_RECOGNITION, group, on),
    onLinkRecognitionChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, state: LinkRecognitionState) => cb(state);
      ipcRenderer.on(IPC.LINK_RECOGNITION_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.LINK_RECOGNITION_CHANGED, handler);
    },
    getMarkdownZoom: () => ipcRenderer.invoke(IPC.GET_MARKDOWN_ZOOM),
    updateMarkdownZoom: (zoom) => ipcRenderer.invoke(IPC.UPDATE_MARKDOWN_ZOOM, zoom),
    onReadingZoomCommand: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, command: ReadingZoomCommand) => cb(command);
      ipcRenderer.on(IPC.READING_ZOOM_COMMAND, handler);
      return () => ipcRenderer.removeListener(IPC.READING_ZOOM_COMMAND, handler);
    },
    getSystemTextScale: () => ipcRenderer.invoke(IPC.GET_SYSTEM_TEXT_SCALE),
    onSystemTextScaleChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, percent: number) => cb(percent);
      ipcRenderer.on(IPC.SYSTEM_TEXT_SCALE_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.SYSTEM_TEXT_SCALE_CHANGED, handler);
    },
    getReadingPrefs: () => ipcRenderer.invoke(IPC.GET_READING_PREFS),
    updateReadingPrefs: (patch) => ipcRenderer.invoke(IPC.UPDATE_READING_PREFS, patch),
    getSidebarView: () => ipcRenderer.invoke(IPC.GET_SIDEBAR_VIEW),
    updateSidebarView: (patch) => ipcRenderer.invoke(IPC.UPDATE_SIDEBAR_VIEW, patch),

    getCaptureSettings: () => ipcRenderer.invoke(IPC.GET_CAPTURE_SETTINGS),
    updateCaptureSettings: (settings) => ipcRenderer.invoke(IPC.UPDATE_CAPTURE_SETTINGS, settings),
    getQuickExport: () => ipcRenderer.invoke(IPC.GET_QUICK_EXPORT),
    updateQuickExport: (settings) => ipcRenderer.invoke(IPC.UPDATE_QUICK_EXPORT, settings),

    getFlows: () => ipcRenderer.invoke(IPC.FLOW_GET_ALL),
    saveFlow: (flow, source, reviewed) => ipcRenderer.invoke(IPC.FLOW_SAVE, flow, source, reviewed),
    listFlowVersions: (flowId) => ipcRenderer.invoke(IPC.FLOW_VERSIONS_LIST, flowId),
    restoreFlowVersion: (flowId, vid) => ipcRenderer.invoke(IPC.FLOW_VERSION_RESTORE, flowId, vid),
    deleteFlowVersion: (flowId, vid) => ipcRenderer.invoke(IPC.FLOW_VERSION_DELETE, flowId, vid),
    clearFlowVersions: (flowId) => ipcRenderer.invoke(IPC.FLOW_VERSIONS_CLEAR, flowId),
    deleteFlow: (flowId) => ipcRenderer.invoke(IPC.FLOW_DELETE, flowId),
    deleteFlows: (flowIds) => ipcRenderer.invoke(IPC.FLOW_DELETE_MANY, flowIds),
    setFlowsEnabled: (flowIds, enabled) => ipcRenderer.invoke(IPC.FLOW_SET_ENABLED_MANY, flowIds, enabled),
    duplicateFlow: (flowId) => ipcRenderer.invoke(IPC.FLOW_DUPLICATE, flowId),
    reorderFlows: (orderedIds) => ipcRenderer.invoke(IPC.FLOW_REORDER, orderedIds),
    listFlowFolders: () => ipcRenderer.invoke(IPC.FLOW_FOLDER_LIST),
    createFlowFolder: (name, restoreIds) => ipcRenderer.invoke(IPC.FLOW_FOLDER_CREATE, name, restoreIds),
    renameFlowFolder: (from, to) => ipcRenderer.invoke(IPC.FLOW_FOLDER_RENAME, from, to),
    deleteFlowFolder: (name) => ipcRenderer.invoke(IPC.FLOW_FOLDER_DELETE, name),
    moveFlowsToFolder: (flowIds, folder, before) => ipcRenderer.invoke(IPC.FLOW_FOLDER_MOVE, flowIds, folder, before),
    onFlowFoldersChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, folders: FlowFolder[]) => cb(folders);
      ipcRenderer.on(IPC.FLOW_FOLDERS_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.FLOW_FOLDERS_CHANGED, handler);
    },
    runFlowFolder: (folder) => ipcRenderer.invoke(IPC.FLOW_FOLDER_RUN, folder),
    stopFlowFolderRun: (folder) => ipcRenderer.invoke(IPC.FLOW_FOLDER_RUN_STOP, folder),
    listFlowFolderRuns: () => ipcRenderer.invoke(IPC.FLOW_FOLDER_RUN_LIST),
    onFlowFolderRunsChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, states: FlowFolderRunState[]) => cb(states);
      ipcRenderer.on(IPC.FLOW_FOLDER_RUN_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.FLOW_FOLDER_RUN_CHANGED, handler);
    },
    getFlowSortModel: () => ipcRenderer.invoke(IPC.FLOW_FOLDER_SORT_GET_MODEL),
    proposeFlowSort: (request) => ipcRenderer.invoke(IPC.FLOW_FOLDER_SORT_PROPOSE, request),
    cancelFlowSort: () => ipcRenderer.invoke(IPC.FLOW_FOLDER_SORT_CANCEL),
    applyFlowSort: (proposalId, picks) => ipcRenderer.invoke(IPC.FLOW_FOLDER_SORT_APPLY, proposalId, picks),
    undoFlowSort: () => ipcRenderer.invoke(IPC.FLOW_FOLDER_SORT_UNDO),
    executeFlow: (flowId) => ipcRenderer.invoke(IPC.FLOW_EXECUTE, flowId),
    runChatCommand: (flowId, command, input, conversationPath, progressId, modelUrl, attachments) =>
      ipcRenderer.invoke(IPC.FLOW_RUN_CHAT_COMMAND, flowId, command, input, conversationPath, progressId, modelUrl, attachments),
    onChatCommandProgress: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, payload: { progressId: string; progress: StepProgress }) => cb(payload);
      ipcRenderer.on(IPC.FLOW_CHAT_COMMAND_PROGRESS, handler);
      return () => ipcRenderer.removeListener(IPC.FLOW_CHAT_COMMAND_PROGRESS, handler);
    },
    runAgentCommand: (goal, targetUrl, runId, conversationPath, attachments, mcpServerIds, web, knowledgeOnly, knowledgeFiles) =>
      ipcRenderer.invoke(IPC.AGENT_RUN, goal, targetUrl, runId, conversationPath, attachments, mcpServerIds, web, knowledgeOnly, knowledgeFiles),
    setConversationConnectors: (filePath, serverIds, web, agent, knowledgeOnly, knowledgeFiles) =>
      ipcRenderer.invoke(IPC.AGENT_SET_CONNECTORS, filePath, serverIds, web, agent, knowledgeOnly, knowledgeFiles),
    resumeAgentRun: (runId, answer, providerUrl, attachments) => ipcRenderer.invoke(IPC.AGENT_RESUME, runId, answer, providerUrl, attachments),
    cancelAgentRun: (runId, takeBack) => ipcRenderer.invoke(IPC.AGENT_CANCEL, runId, takeBack),
    noteAgentRun: (runId, text) => ipcRenderer.invoke(IPC.AGENT_NOTE, runId, text),
    listResumableAgentRuns: () => ipcRenderer.invoke(IPC.AGENT_LIST_RESUMABLE),
    getAgentRun: (runId) => ipcRenderer.invoke(IPC.AGENT_GET_RUN, runId),
    discardAgentRun: (runId) => ipcRenderer.invoke(IPC.AGENT_DISCARD, runId),
    abortFlow: (flowId) => ipcRenderer.invoke(IPC.FLOW_ABORT, flowId),
    stopChatCommand: (progressId) => ipcRenderer.invoke(IPC.FLOW_STOP_CHAT_COMMAND, progressId),
    generateFlow: (request) => ipcRenderer.invoke(IPC.FLOW_GENERATE, request),
    getFlowAiUrl: () => ipcRenderer.invoke(IPC.FLOW_GET_AI_URL),
    onFlowBuildProgress: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, payload: FlowBuildPayload) => cb(payload);
      ipcRenderer.on(IPC.FLOW_BUILD_PROGRESS, handler);
      return () => ipcRenderer.removeListener(IPC.FLOW_BUILD_PROGRESS, handler);
    },
    previewSchedule: (trigger) => ipcRenderer.invoke(IPC.FLOW_PREVIEW_SCHEDULE, trigger),
    getWatchMissing: () => ipcRenderer.invoke(IPC.FLOW_WATCH_MISSING_GET),
    getFlowSetupBlockers: (skills) => ipcRenderer.invoke(IPC.FLOW_SETUP_BLOCKERS, skills),
    onWatchMissing: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, flowIds: string[]) => cb(flowIds);
      ipcRenderer.on(IPC.FLOW_WATCH_MISSING, handler);
      return () => ipcRenderer.removeListener(IPC.FLOW_WATCH_MISSING, handler);
    },
    getLineAccountsOff: () => ipcRenderer.invoke(IPC.FLOW_LINE_ACCOUNTS_OFF_GET),
    onLineAccountsOff: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, accounts: string[]) => cb(accounts);
      ipcRenderer.on(IPC.FLOW_LINE_ACCOUNTS_OFF, handler);
      return () => ipcRenderer.removeListener(IPC.FLOW_LINE_ACCOUNTS_OFF, handler);
    },
    exportFlow: (flow) => ipcRenderer.invoke(IPC.FLOW_EXPORT, flow),
    exportFlowResult: (content, defaultFileName) => ipcRenderer.invoke(IPC.FLOW_EXPORT_RESULT, { content, defaultFileName }),
    onFlowExecutionLog: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, log: FlowExecutionLog) => cb(log);
      ipcRenderer.on(IPC.FLOW_EXECUTION_LOG, handler);
      return () => ipcRenderer.removeListener(IPC.FLOW_EXECUTION_LOG, handler);
    },
    onFlowCreated: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, flow: FlowDefinition) => cb(flow);
      ipcRenderer.on(IPC.FLOW_CREATED, handler);
      return () => ipcRenderer.removeListener(IPC.FLOW_CREATED, handler);
    },
    onFlowUpdated: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, flow: FlowDefinition) => cb(flow);
      ipcRenderer.on(IPC.FLOW_UPDATED, handler);
      return () => ipcRenderer.removeListener(IPC.FLOW_UPDATED, handler);
    },
    onFlowRemoved: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, flowId: string) => cb(flowId);
      ipcRenderer.on(IPC.FLOW_REMOVED, handler);
      return () => ipcRenderer.removeListener(IPC.FLOW_REMOVED, handler);
    },
    onFlowsChanged: (cb) => {
      const handler = () => cb();
      ipcRenderer.on(IPC.FLOWS_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.FLOWS_CHANGED, handler);
    },
    onFlowExecutionStarted: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, event: FlowExecutionEvent) => cb(event);
      ipcRenderer.on(IPC.FLOW_EXECUTION_STARTED, handler);
      return () => ipcRenderer.removeListener(IPC.FLOW_EXECUTION_STARTED, handler);
    },
    onFlowExecutionEnded: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, event: FlowExecutionEvent) => cb(event);
      ipcRenderer.on(IPC.FLOW_EXECUTION_ENDED, handler);
      return () => ipcRenderer.removeListener(IPC.FLOW_EXECUTION_ENDED, handler);
    },

    rssHasCheckpoint: (stepId) => ipcRenderer.invoke(IPC.RSS_HAS_CHECKPOINT, stepId),
    rssClearCheckpoint: (stepId) => ipcRenderer.invoke(IPC.RSS_CLEAR_CHECKPOINT, stepId),
    rssDiscoverFeed: (siteUrl) => ipcRenderer.invoke(IPC.RSS_DISCOVER_FEED, siteUrl),
    rssPreviewFeed: (request) => ipcRenderer.invoke(IPC.RSS_PREVIEW_FEED, request),
    rssCancelPreview: (slot) => ipcRenderer.invoke(IPC.RSS_CANCEL_PREVIEW, slot),
    rssAnalyzeKinds: (request) => ipcRenderer.invoke(IPC.RSS_ANALYZE_KINDS, request),
    rssTrySkip: (request) => ipcRenderer.invoke(IPC.RSS_TRY_SKIP, request),
    rssCancelSkipSetup: (slot) => ipcRenderer.invoke(IPC.RSS_CANCEL_SKIP_SETUP, slot),
    rssSkippedList: (stepId) => ipcRenderer.invoke(IPC.RSS_SKIPPED_LIST, stepId),

    scraperHasCheckpoint: (stepId) => ipcRenderer.invoke(IPC.SCRAPER_HAS_CHECKPOINT, stepId),
    scraperClearCheckpoint: (stepId) => ipcRenderer.invoke(IPC.SCRAPER_CLEAR_CHECKPOINT, stepId),
    scraperPickSelector: (args) => ipcRenderer.invoke(IPC.SCRAPER_PICK_SELECTOR, args),

    ytSubsHasCheckpoint: (stepId) => ipcRenderer.invoke(IPC.YT_SUBS_HAS_CHECKPOINT, stepId),
    ytSubsClearCheckpoint: (stepId) => ipcRenderer.invoke(IPC.YT_SUBS_CLEAR_CHECKPOINT, stepId),
    xPostsHasCheckpoint: (stepId) => ipcRenderer.invoke(IPC.X_POSTS_HAS_CHECKPOINT, stepId),
    xPostsClearCheckpoint: (stepId) => ipcRenderer.invoke(IPC.X_POSTS_CLEAR_CHECKPOINT, stepId),
    pttBoardHasCheckpoint: (stepId) => ipcRenderer.invoke(IPC.PTT_BOARD_HAS_CHECKPOINT, stepId),
    pttBoardClearCheckpoint: (stepId) => ipcRenderer.invoke(IPC.PTT_BOARD_CLEAR_CHECKPOINT, stepId),
    lineReadHasCheckpoint: (stepId) => ipcRenderer.invoke(IPC.LINE_READ_HAS_CHECKPOINT, stepId),
    lineReadClearCheckpoint: (stepId) => ipcRenderer.invoke(IPC.LINE_READ_CLEAR_CHECKPOINT, stepId),
    pttFindBoards: (query) => ipcRenderer.invoke(IPC.PTT_FIND_BOARDS, query),
    pttPreviewBoard: (request) => ipcRenderer.invoke(IPC.PTT_PREVIEW_BOARD, request),
    pttCancelPreview: (slot) => ipcRenderer.invoke(IPC.PTT_CANCEL_PREVIEW, slot),
    pricePagePreview: (request) => ipcRenderer.invoke(IPC.PRICE_PAGE_PREVIEW, request),
    pricePageCancelPreview: (slot) => ipcRenderer.invoke(IPC.PRICE_PAGE_CANCEL_PREVIEW, slot),
    kbList: () => ipcRenderer.invoke(IPC.KB_LIST),
    kbPickFolder: () => ipcRenderer.invoke(IPC.KB_PICK_FOLDER),
    kbSave: (request) => ipcRenderer.invoke(IPC.KB_SAVE, request),
    kbRemove: (id) => ipcRenderer.invoke(IPC.KB_REMOVE, id),
    kbSync: (id) => ipcRenderer.invoke(IPC.KB_SYNC, id),
    kbOpenCitation: (url) => ipcRenderer.invoke(IPC.KB_OPEN_CITATION, url),
    kbOpenFolder: (id) => ipcRenderer.invoke(IPC.KB_OPEN_FOLDER, id),
    kbFiles: (id, rel) => ipcRenderer.invoke(IPC.KB_FILES, id, rel),
    kbFileDetail: (id, rel) => ipcRenderer.invoke(IPC.KB_FILE_DETAIL, id, rel),
    kbFilePreview: (id, rel) => ipcRenderer.invoke(IPC.KB_FILE_PREVIEW, id, rel),
    kbSearch: (id, query) => ipcRenderer.invoke(IPC.KB_SEARCH, id, query),
    kbPickFiles: () => ipcRenderer.invoke(IPC.KB_PICK_FILES),
    kbImport: (id, paths) => ipcRenderer.invoke(IPC.KB_IMPORT, id, paths),
    kbDeleteFiles: (id, rels) => ipcRenderer.invoke(IPC.KB_DELETE_FILES, id, rels),
    kbOpenFile: (id, rel) => ipcRenderer.invoke(IPC.KB_OPEN_FILE, id, rel),
    kbRevealFile: (id, rel) => ipcRenderer.invoke(IPC.KB_REVEAL_FILE, id, rel),
    kbAnalyze: (id, rels, model) => ipcRenderer.invoke(IPC.KB_ANALYZE, id, rels, model),
    kbAnalyzeCancel: (id, rels) => ipcRenderer.invoke(IPC.KB_ANALYZE_CANCEL, id, rels),
    kbAiClear: (id, rels) => ipcRenderer.invoke(IPC.KB_AI_CLEAR, id, rels),
    onKbAnalysis: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, event: KnowledgeAnalysisEvent) => cb(event);
      ipcRenderer.on(IPC.KB_ANALYSIS, handler);
      return () => ipcRenderer.removeListener(IPC.KB_ANALYSIS, handler);
    },
    onKbStatus: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, status: KnowledgeStatus) => cb(status);
      ipcRenderer.on(IPC.KB_STATUS, handler);
      return () => ipcRenderer.removeListener(IPC.KB_STATUS, handler);
    },
    onKbChanged: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, bases: KnowledgeBase[]) => cb(bases);
      ipcRenderer.on(IPC.KB_CHANGED, handler);
      return () => ipcRenderer.removeListener(IPC.KB_CHANGED, handler);
    },
  };
}
