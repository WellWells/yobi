import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Box, Flex, Stack, Title } from '@mantine/core';
import { PERSON_INSTRUCTIONS_MAX, PERSON_NAME_MAX } from '../../../../shared/people';
import { ListCard, ListRow } from '../../components/ListCard';
import { SettingsDialog } from '../../components/SettingsDialog';
import { useLocaleName } from '../../components/SettingsMenu';
import { useHandheld } from '../../hooks/useHandheld';
import { usePageSwipe } from '../../hooks/usePageSwipe';
import { useWidthBelow } from '../../hooks/useWidthBelow';
import { isMainView, useAppStore } from '../../store/appStore';
import { useI18nStore } from '../../store/i18nStore';
import { backInSettings, useSettingsPlaceStore } from '../../store/settingsPlaceStore';
import { handleRovingKey } from '../../utils/rovingFocus';
import { FreezeWhileHidden } from '../../views/settings/FreezeWhileHidden';
import { SettingsTabStrip } from '../../views/settings/SettingsTabStrip';
import { CATEGORY_ICON } from '../../views/settings/categoryIcons';
import { FitSelectDropdown, NavItem, SectionCard, SettingRow } from '../../views/settings/components';
import { useAnswerPrefs } from '../../views/settings/hooks/useAnswerPrefs';
import { AppearanceSection } from '../../views/settings/sections/AppearanceSection';
import { PersonaCard } from '../../views/settings/sections/PersonaCard';
import placeStyles from '../../views/SettingsPlace.module.css';

const PAGES = ['ai', 'general', 'appearance'] as const;
type Page = (typeof PAGES)[number];

const isPage = (value: string | null): value is Page => (PAGES as readonly (string | null)[]).includes(value);

const SECTION_GAP = 12;
const LIMITS = { nickname: PERSON_NAME_MAX, instructions: PERSON_INSTRUCTIONS_MAX };
const NAV_COMPACT_BELOW = 760;

function AnswerPage(): React.ReactElement {
  const t = useI18nStore((s) => s.t);
  const locale = useI18nStore((s) => s.locale);
  const localeName = useLocaleName();
  const prefs = useAnswerPrefs();
  const { readAnswerPrefs } = prefs;
  useEffect(() => {
    const read = (): void => { if (document.visibilityState === 'visible') readAnswerPrefs(); };
    document.addEventListener('visibilitychange', read);
    const stop = useAppStore.subscribe(({ currentView }, before) => { if (currentView !== before.currentView && !isMainView(currentView)) read(); });
    return () => { document.removeEventListener('visibilitychange', read); stop(); };
  }, [readAnswerPrefs]);
  return <PersonaCard prefs={prefs} t={t} localeLabel={localeName(locale)} sectionGap={SECTION_GAP} limits={LIMITS} />;
}

function LanguagePage(): React.ReactElement {
  const t = useI18nStore((s) => s.t);
  const locale = useI18nStore((s) => s.locale);
  const available = useI18nStore((s) => s.availableLocales);
  const setLocale = useI18nStore((s) => s.setLocale);
  const localeName = useLocaleName();
  return (
    <SectionCard>
      <SettingRow
        label={t('settings.language')}
        control={(
          <FitSelectDropdown
            aria-label={t('settings.language')}
            value={locale}
            options={available.map((code) => ({ value: code, label: localeName(code) }))}
            onChange={(code) => { void setLocale(code); }}
          />
        )}
      />
    </SectionCard>
  );
}

function Pages(): React.ReactElement {
  const t = useI18nStore((s) => s.t);
  const [page, setPage] = useState<Page>('ai');
  const asList = useHandheld();
  const [root, compact] = useWidthBelow(NAV_COMPACT_BELOW);
  const place = useSettingsPlaceStore((s) => s.page);
  const setPlace = useSettingsPlaceStore((s) => s.setPage);
  const onList = asList && place === null;
  const frame = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  usePageSwipe(frame, asList && !onList ? page : null, backInSettings);
  const nameOf = (id: Page): string => t(`settings.group.${id}`);

  const request = useAppStore((s) => s.settingsCategoryRequest);
  useEffect(() => {
    if (!request) return;
    if (isPage(request)) {
      setPage(request);
      if (asList) setPlace(nameOf(request));
    }
    useAppStore.getState().clearSettingsCategoryRequest();
  }, [request]);
  useEffect(() => { if (asList && place !== null) setPlace(nameOf(page)); }, [asList, t]);
  useLayoutEffect(() => { content.current?.scrollTo({ top: 0 }); }, [page]);

  const entries = PAGES.map((id) => (
    <NavItem
      key={id}
      icon={React.createElement(CATEGORY_ICON[id], { size: 14 })}
      label={nameOf(id)}
      active={page === id}
      tabbable={page === id}
      hasMatch={false}
      tab={compact}
      onClick={() => setPage(id)}
    />
  ));
  const block = (id: Page, body: React.ReactNode): React.ReactNode => (
    <Box display={page === id ? 'block' : 'none'}><FreezeWhileHidden shown={page === id && !onList}>{body}</FreezeWhileHidden></Box>
  );

  return (
    <Flex ref={root} flex={1} bg="var(--mantine-color-body)" style={{ overflow: 'hidden' }}>
      {!compact && !asList && (
        <Box
          component="nav"
          aria-label={t('a11y.c.settingsNav')}
          w={240}
          p={8}
          bg="var(--mantine-color-default)"
          style={{ borderRight: '1px solid var(--mantine-color-default-border)', flexShrink: 0 }}
        >
          <Stack gap={4} onKeyDown={(event) => handleRovingKey(event, '[data-nav-item]', 'vertical')}>{entries}</Stack>
        </Box>
      )}
      <Stack flex={1} gap={0} miw={0} style={{ overflow: 'hidden' }}>
        {compact && !asList && <SettingsTabStrip activeKey={page} label={t('a11y.c.settingsNav')}>{entries}</SettingsTabStrip>}
        <Box ref={frame} className={asList ? placeStyles.frame : undefined} data-place={onList ? 'list' : 'page'} style={asList ? undefined : { display: 'contents' }}>
          {asList && (
            <Box component="nav" aria-label={t('a11y.c.settingsNav')} className={placeStyles.list} px={16} pt={4} pb="calc(2rem + var(--safe-bottom, 0px))" style={{ overflowY: 'auto' }}>
              <ListCard>
                {PAGES.map((id) => (
                  <ListRow
                    key={id}
                    data-settings-page={id}
                    kind="page"
                    icon={React.createElement(CATEGORY_ICON[id], { size: 20 })}
                    label={nameOf(id)}
                    onClick={() => { setPage(id); setPlace(nameOf(id)); }}
                  />
                ))}
              </ListCard>
            </Box>
          )}
          <Box className={asList ? placeStyles.page : undefined} style={asList ? undefined : { display: 'contents' }}>
            <Box
              ref={content}
              flex={1}
              mih={0}
              p={asList ? '8px 16px calc(40px + var(--safe-bottom, 0px))' : '24px 20px 40px'}
              style={{ overflowY: 'auto', scrollbarGutter: 'stable' }}
            >
              <Box maw={720} mx="auto">
                {!asList && <Title order={1} fz="var(--font-size-3xl)" fw={700} c="var(--mantine-color-text)" mb={16}>{nameOf(page)}</Title>}
                {block('ai', <AnswerPage />)}
                {block('general', <LanguagePage />)}
                {block('appearance', <AppearanceSection t={t} showSection={() => true} sectionGap={SECTION_GAP} guest />)}
              </Box>
            </Box>
          </Box>
        </Box>
      </Stack>
    </Flex>
  );
}

export function MemberSettings(): React.ReactElement {
  const opened = useAppStore((s) => !isMainView(s.currentView));
  const close = useAppStore((s) => s.closeSettings);
  return <SettingsDialog opened={opened} onClose={close}><Pages /></SettingsDialog>;
}
