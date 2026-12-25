import React, { useCallback, useState } from 'react';
import { Box } from '@mantine/core';

import { useShallow } from 'zustand/react/shallow';
import { useI18nStore } from '../../store/i18nStore';
import { useAppStore } from '../../store/appStore';
import { applyShortcutSnapshot } from '../../shortcuts/applyShortcutSnapshot';
import { useFlowStore } from '../../store/useFlowStore';
import { useThemeStore, resolveThemePreference } from '../../store/themeStore';
import { initReadingFromConfig } from '../../store/readingStore';
import { initSidebarViewFromConfig } from '../../store/sidebarViewStore';
import { initLinkRecognitionFromConfig } from '../../store/linkRecognitionStore';
import { settingsApi, fileApi, systemApi } from '../../api/electronApi';
import { initChatDisplayFromConfig } from '../../hooks/useAppBootstrap';
import type { BackupImportResult, SettingsSnapshot } from '../../../../shared/types';

import { openFromCategory } from '../../store/settingsPlaceStore';
import { GroupHeader } from './components';
import { FreezeWhileHidden } from './FreezeWhileHidden';
import { useHotkeyRecorder, useRegionHotkeyRecorder } from './hooks/useHotkeyRecorder';
import { useQuickExportRecorder } from './hooks/useQuickExportRecorder';
import { useExportPreferences } from './hooks/useExportPreferences';
import { useShareSettings } from './hooks/useShareSettings';
import { usePromptPrefs } from './hooks/usePromptPrefs';
import { useLinkAnalysisPreferences } from './hooks/useLinkAnalysisPreferences';
import { useSystemSettings } from './hooks/useSystemSettings';
import { useTelegramSettings } from './hooks/useTelegramSettings';
import { useLineSettings } from './hooks/useLineSettings';
import { useBotCommands } from './hooks/useBotCommands';
import { useAccountSettings } from './hooks/useAccountSettings';
import { useByokSettings } from './hooks/useByokSettings';
import { useByokGroups } from './hooks/useByokGroups';
import { useMcpServers } from './hooks/useMcpServers';
import { useUserMemory } from './hooks/useUserMemory';
import { useBotAccess } from './hooks/useBotAccess';
import { MemorySection } from './sections/MemorySection';
import { TAG_SETS } from './hooks/useSettingsNav';
import type { Category, useSettingsNav } from './hooks/useSettingsNav';
import { GeneralSection } from './sections/GeneralSection';
import { ShortcutsSection } from './sections/ShortcutsSection';
import { AppearanceSection } from './sections/AppearanceSection';
import { ExportSection } from './sections/ExportSection';
import { NotificationsSection } from './sections/NotificationsSection';
import { AiSection } from './sections/AiSection';
import { ModelSourcesSection } from './sections/ModelSourcesSection';
import { AnalysisModelSettings } from './sections/AnalysisModelSettings';
import { MapsPromptSetting } from './sections/MapsPromptSetting';
import { MapsLinkSetting } from './sections/MapsLinkSetting';
import { ByokSection } from './sections/ByokSection';
import { McpSection } from './sections/McpSection';
import { KnowledgeSection } from './sections/knowledge/KnowledgeSection';
import { SkillsSection } from './sections/skills/SkillsSection';
import { PermissionsSection } from './sections/permissions/PermissionsSection';
import { BotCommandsSection } from './sections/BotCommandsSection';
import { TelegramSection } from './sections/TelegramSection';
import { LineSection } from './sections/LineSection';
import { SocketBotSection } from './sections/SocketBotSection';
import { PhoneSection } from './sections/phone/PhoneSection';
import { useSocketBotSettings } from './hooks/useSocketBotSettings';
import { anyBotEnabled as anyRosterBotEnabled } from './sections/botPermissionsView';
import { LiveStatsSection } from './sections/StatsSection';
import { SystemSection } from './sections/SystemSection';
import { LinkRecognitionSetting } from './sections/LinkRecognitionSetting';
import { YtdlToolsSetting } from './sections/YtdlToolsSetting';
import type { DangerAction } from './sections/SystemSection';

const SECTION_GAP = 12;

interface Props {
  nav: ReturnType<typeof useSettingsNav>;
  onSettingsPage: boolean;
  onList: boolean;
}

export function SettingsCategories({ nav, onSettingsPage, onList }: Props): React.ReactElement {
  const { t, locale, setLocale, availableLocales, localeTranslations, refreshLocales } = useI18nStore(
    useShallow((s) => ({
      t: s.t,
      locale: s.locale,
      setLocale: s.setLocale,
      availableLocales: s.availableLocales,
      localeTranslations: s.localeTranslations,
      refreshLocales: s.refreshLocales,
    })),
  );
  const { setFiles, selectFile, setFileContent } = useAppStore(
    useShallow((s) => ({
      setFiles: s.setFiles,
      selectFile: s.selectFile,
      setFileContent: s.setFileContent,
    })),
  );
  const setTheme = useThemeStore((s) => s.setTheme);

  const hotkey = useHotkeyRecorder();
  const quickExport = useQuickExportRecorder();
  const regionHotkey = useRegionHotkeyRecorder();
  const exportPreferences = useExportPreferences();
  const shareSettings = useShareSettings();
  const prefs = usePromptPrefs();
  const analysis = useLinkAnalysisPreferences();
  const system = useSystemSettings();
  const telegram = useTelegramSettings();
  const line = useLineSettings();
  const botCommands = useBotCommands();
  const account = useAccountSettings();
  const { applyOneShotTemporaryChatReset, applyProviderFallbackReset } = account;
  const byok = useByokSettings();
  const byokGroups = useByokGroups(byok.snapshot, byok.applySnapshot);
  const mcp = useMcpServers();
  const userMemory = useUserMemory();
  const discord = useSocketBotSettings('discord');
  const slack = useSocketBotSettings('slack');
  const lineSelf = useSocketBotSettings('lineSelf');
  const botAccess = useBotAccess({ telegram, line, discord, slack, lineSelf, memory: userMemory, mcp, t });

  const [dangerAction, setDangerAction] = useState<DangerAction>(null);
  const [restores, setRestores] = useState(0);
  const applySettingsSnapshot = useCallback(async (snapshot: SettingsSnapshot) => {
    await applyShortcutSnapshot(snapshot);
    prefs.applyPromptReset(snapshot.promptPreferences, snapshot.syncSystemLanguageToModel, snapshot.youtubePrompt, snapshot.storyStyle);
    analysis.applyReset(snapshot.linkAnalysis);
    system.applySystemReset(
      snapshot.notifyOnComplete,
      snapshot.responseTimeout,
      snapshot.closeToTray,
      snapshot.launchAtStartup,
      snapshot.notifyEvents,
    );
    applyOneShotTemporaryChatReset(snapshot.oneShotTemporaryChat);
    applyProviderFallbackReset(snapshot.providerFallback);
    byokGroups.closeForm();
    mcp.closeForm();
    userMemory.openForm(null);
    setRestores((count) => count + 1);
    setTheme(resolveThemePreference(snapshot.theme));
    initReadingFromConfig();
    initSidebarViewFromConfig();
    initChatDisplayFromConfig();
    await setLocale(snapshot.locale, { persist: false });
    await window.electronAPI.setLocaleAuto(snapshot.locale);
    initLinkRecognitionFromConfig();
    await Promise.allSettled([
      telegram.loadTelegramSettings(), line.loadLineSettings(), discord.load(), slack.load(), lineSelf.load(),
      botCommands.loadBotCommands(), byok.startOver(), shareSettings.load(),
    ]);
  }, [prefs, analysis, system, applyOneShotTemporaryChatReset, applyProviderFallbackReset, telegram, line, discord, slack, lineSelf, botCommands, byok, byokGroups, mcp, userMemory, shareSettings, setTheme, setLocale]);

  const getLocaleLabel = useCallback((localeCode: string): string => {
    const selfName = localeTranslations[localeCode]?.['language.name.self'];
    return typeof selfName === 'string' && selfName.trim() ? selfName : localeCode;
  }, [localeTranslations]);

  const setView = useAppStore((s) => s.setView);
  const selectFlow = useFlowStore((s) => s.selectFlow);

  const handleOpenFlow = useCallback((flowId: string) => {
    selectFlow(flowId);
    setView('flow');
  }, [selectFlow, setView]);

  const handleOpenLanguagesFolder = useCallback(async (): Promise<void> => {
    await settingsApi.openLanguagesFolder();
    await refreshLocales();
  }, [refreshLocales]);

  const handleResetSettings = useCallback(async () => {
    await settingsApi.resetSettings();
  }, []);

  const handleOpenConfigDir = useCallback(async () => {
    await systemApi.openConfigDir();
  }, []);

  const handleBackupRestored = useCallback(async (result: BackupImportResult) => {
    if (result.snapshot) await applySettingsSnapshot(result.snapshot);
    if (result.restored.includes('flows')) {
      await useFlowStore.getState().loadFlows();
    }
  }, [applySettingsSnapshot]);

  const handleClearHistory = useCallback(async () => {
    const deletedCount = await fileApi.deleteAll();
    if (deletedCount <= 0) return;
    setFiles([]);
    selectFile(null);
    setFileContent(null);
  }, [setFiles, selectFile, setFileContent]);

  const handleConfirmDangerAction = useCallback(async () => {
    const action = dangerAction;
    setDangerAction(null);
    if (action === 'reset') await handleResetSettings();
    else if (action === 'clear-history') await handleClearHistory();
  }, [dangerAction, handleResetSettings, handleClearHistory]);

  const categoryBlock = (category: Category, content: React.ReactNode): React.ReactNode => {
    const shown = nav.showCategory(category);
    return (
      <Box key={category === 'system' ? category : `${category} ${restores}`} display={shown ? 'block' : 'none'}>
        {nav.isSearching && <GroupHeader label={t(`settings.group.${category}`)} />}
        <FreezeWhileHidden shown={onSettingsPage && shown && !onList} pending={nav.searchPending}>{content}</FreezeWhileHidden>
      </Box>
    );
  };

  const anyBotEnabled = anyRosterBotEnabled(botAccess.roster);

  return (
    <>
      {}
      {categoryBlock('accounts', (
        <>
          <AnalysisModelSettings
            analysis={analysis}
            t={t}
            visible={nav.showSection(TAG_SETS.modelDefaults, 'accounts')}
            sectionGap={SECTION_GAP}
          />
          <ModelSourcesSection
            account={account}
            t={t}
            showSection={(tags) => nav.showSection(tags, 'accounts')}
            sectionGap={SECTION_GAP}
          />
          <ByokSection
            byok={byok}
            byokGroups={byokGroups}
            t={t}
            showSection={(tags) => nav.showSection(tags, 'accounts')}
            sectionGap={SECTION_GAP}
          />
        </>
      ))}

      {categoryBlock('ai', (
        <AiSection
          system={system}
          prefs={prefs}
          t={t}
          localeLabel={getLocaleLabel(locale)}
          showSection={(tags) => nav.showSection(tags, 'ai')}
          sectionGap={SECTION_GAP}
        >
          <MapsPromptSetting
            analysis={analysis}
            t={t}
            visible={nav.showSection(TAG_SETS.mapsPrompt, 'ai')}
            sectionGap={SECTION_GAP}
          />
        </AiSection>
      ))}

      {categoryBlock('memory', (
        <MemorySection
          memory={userMemory}
          roster={botAccess.roster}
          t={t}
          locale={locale}
          showSection={(tags) => nav.showSection(tags, 'memory')}
          sectionGap={SECTION_GAP}
        />
      ))}

      {categoryBlock('connectors', (
        <>
        <KnowledgeSection
          t={t}
          visible={nav.showSection(TAG_SETS.knowledge, 'connectors')}
          sectionGap={SECTION_GAP}
        />
        <McpSection
          mcp={mcp}
          roster={botAccess.roster}
          t={t}
          showSection={(tags) => nav.showSection(tags, 'connectors')}
          sectionGap={SECTION_GAP}
        />
        </>
      ))}

      {categoryBlock('skills', (
        <SkillsSection
          t={t}
          showSection={(tags) => nav.showSection(tags, 'skills')}
          sectionGap={SECTION_GAP}
        />
      ))}

      {categoryBlock('permissions', (
        <PermissionsSection
          navigate={(category) => openFromCategory('permissions', category)}
          t={t}
          showSection={(tags) => nav.showSection(tags, 'permissions')}
          sectionGap={SECTION_GAP}
        />
      ))}

      {categoryBlock('phone', (
        <PhoneSection
          t={t}
          showSection={(tags) => nav.showSection(tags, 'phone')}
          isSearching={nav.isSearching}
          sectionGap={SECTION_GAP}
        />
      ))}

      {categoryBlock('bots', (
        <>
          <TelegramSection
            telegram={telegram}
            access={botAccess.telegram}
            t={t}
            showSection={(tags) => nav.showSection(tags, 'bots')}
            isSearching={nav.isSearching}
            sectionGap={SECTION_GAP}
          />
          <LineSection
            line={line}
            access={botAccess.line}
            t={t}
            showSection={(tags) => nav.showSection(tags, 'bots')}
            isSearching={nav.isSearching}
            sectionGap={SECTION_GAP}
          />
          {([lineSelf, discord, slack] as const).map((bot) => (
            <SocketBotSection
              key={bot.platform}
              bot={bot}
              access={botAccess[bot.platform]}
              t={t}
              showSection={(tags) => nav.showSection(tags, 'bots')}
              isSearching={nav.isSearching}
              sectionGap={SECTION_GAP}
            />
          ))}
          <BotCommandsSection
            botCommands={botCommands}
            anyBotEnabled={anyBotEnabled}
            roster={botAccess.roster}
            t={t}
            showSection={(tags) => nav.showSection(tags, 'bots')}
            isSearching={nav.isSearching}
            sectionGap={SECTION_GAP}
          />
        </>
      ))}

      {categoryBlock('links', (
        <>
          {}
          <YtdlToolsSetting t={t} visible={nav.showSection(TAG_SETS.ytdl, 'links')} sectionGap={SECTION_GAP} roster={botAccess.roster} />
          <MapsLinkSetting analysis={analysis} t={t} visible={nav.showSection(TAG_SETS.maps, 'links')} sectionGap={SECTION_GAP} />
          <LinkRecognitionSetting t={t} visible={nav.showSection(TAG_SETS.links, 'links')} sectionGap={SECTION_GAP} />
        </>
      ))}

      {categoryBlock('general', (
        <GeneralSection
          system={system}
          t={t}
          locale={locale}
          availableLocales={availableLocales}
          onSetLocale={setLocale}
          getLocaleLabel={getLocaleLabel}
          onOpenLanguagesFolder={handleOpenLanguagesFolder}
          showSection={(tags) => nav.showSection(tags, 'general')}
          sectionGap={SECTION_GAP}
        />
      ))}

      {categoryBlock('appearance', (
        <AppearanceSection
          t={t}
          showSection={(tags) => nav.showSection(tags, 'appearance')}
          sectionGap={SECTION_GAP}
        />
      ))}

      {categoryBlock('notifications', (
        <NotificationsSection
          system={system}
          t={t}
          showSection={(tags) => nav.showSection(tags, 'notifications')}
          sectionGap={SECTION_GAP}
        />
      ))}

      {categoryBlock('export', (
        <ExportSection
          quickExport={quickExport}
          preferences={exportPreferences}
          share={shareSettings}
          t={t}
          showSection={(tags) => nav.showSection(tags, 'export')}
          sectionGap={SECTION_GAP}
        />
      ))}

      {categoryBlock('shortcuts', (
        <ShortcutsSection
          hotkey={hotkey}
          quickExport={quickExport}
          region={regionHotkey}
          t={t}
          showSection={(tags) => nav.showSection(tags, 'shortcuts')}
          sectionGap={SECTION_GAP}
          onOpenFlow={handleOpenFlow}
        />
      ))}

      {categoryBlock('stats', (
        <LiveStatsSection
          t={t}
          showSection={(tags) => nav.showSection(tags, 'stats')}
          sectionGap={SECTION_GAP}
        />
      ))}

      {categoryBlock('system', (
        <SystemSection
          dangerAction={dangerAction}
          setDangerAction={setDangerAction}
          onConfirmDangerAction={handleConfirmDangerAction}
          onOpenConfigDir={handleOpenConfigDir}
          onBackupRestored={handleBackupRestored}
          t={t}
          showSection={(tags) => nav.showSection(tags, 'system')}
          isSearching={nav.isSearching}
          sectionGap={SECTION_GAP}
        />
      ))}
    </>
  );
}
