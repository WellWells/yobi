import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Box, Divider, Flex, Stack, Text, Title } from '@mantine/core';

import { Info, ScrollText, Search } from 'lucide-react';
import { PanelToolbar, ToolbarSearchInput } from '../components/PanelToolbar';
import { useWidthBelow } from '../hooks/useWidthBelow';
import { SettingsTabStrip } from './settings/SettingsTabStrip';
import { LogPanel } from '../components/LogPanel';
import { AboutView } from './AboutView';
import { useUpdateStore } from '../store/useUpdateStore';
import { EmptyState } from '../components/EmptyState';
import { useShallow } from 'zustand/react/shallow';
import { useI18nStore } from '../store/i18nStore';
import { useAppStore } from '../store/appStore';
import { useSecretHealthStore } from '../store/secretHealthStore';
import { SECRET_SCOPE_META } from '../../../shared/types';

import { ListCard, ListRow } from '../components/ListCard';
import { useHandheld } from '../hooks/useHandheld';
import { backInSettings, useSettingsPlaceStore } from '../store/settingsPlaceStore';
import { usePageSwipe } from '../hooks/usePageSwipe';
import placeStyles from './SettingsPlace.module.css';
import { AlertDot } from '../components/ViewNav';
import { NavItem } from './settings/components';
import { handleRovingKey } from '../utils/rovingFocus';
import { isWebClient } from '../utils/webClient';
import { useSettingsNav } from './settings/hooks/useSettingsNav';
import type { Category } from './settings/hooks/useSettingsNav';
import { APP_CATEGORIES_START } from './settings/hooks/settingsSearch';
import { SettingsCategories } from './settings/SettingsCategories';

const NAV_ITEM_SELECTOR = '[data-nav-item]';

const PARTLY_AT_THE_COMPUTER: ReadonlySet<Category> = new Set(['accounts', 'connectors', 'permissions', 'bots', 'shortcuts', 'system']);

export const SETTINGS_NAV_COMPACT_BELOW = 760;

function LocaleRefreshOnShow({ refresh }: { refresh: () => Promise<void> }): null {
  const onSettingsPage = useAppStore((s) => s.currentView === 'settings');
  useEffect(() => {
    if (onSettingsPage) void refresh();
  }, [onSettingsPage, refresh]);
  return null;
}

export const SettingsView: React.FC = () => {
  const { t, refreshLocales } = useI18nStore(useShallow((s) => ({ t: s.t, refreshLocales: s.refreshLocales })));
  const hasUpdate = useUpdateStore((s) => s.hasUpdate);

  const nav = useSettingsNav();
  const page = useAppStore((s) => (s.currentView === 'logs' || s.currentView === 'about' ? s.currentView : 'settings'));
  const onSettingsPage = page === 'settings';

  const contentRef = useRef<HTMLDivElement>(null);
  const [rootRef, compactNav] = useWidthBelow(SETTINGS_NAV_COMPACT_BELOW);
  useLayoutEffect(() => {
    contentRef.current?.scrollTo({ top: 0 });
  }, [nav.activeCategory, nav.isSearching, nav.requestCount]);
  const asList = useHandheld();
  const place = useSettingsPlaceStore((s) => s.page);
  const setPlace = useSettingsPlaceStore((s) => s.setPage);
  const onList = asList && place === null && !nav.isSearching;
  const lastPage = useRef(page);
  if (!onList) lastPage.current = page;
  const drawnPage = onList ? lastPage.current : page;
  const frameRef = useRef<HTMLDivElement>(null);
  usePageSwipe(frameRef, asList && !onList && !nav.isSearching ? page + nav.activeCategory : null, backInSettings);
  const cameFromPage = useSettingsPlaceStore((s) => s.trail.length > 0);
  const pageName = t(page === 'settings' ? `settings.group.${nav.activeCategory}` : `nav.${page}`);
  useEffect(() => {
    if (asList && nav.requestCount > 0) setPlace(pageName);
  }, [nav.requestCount]);
  useEffect(() => {
    if (asList && (page !== 'settings' || place !== null)) setPlace(pageName);
  }, [asList, page, pageName]);
  const closed = useSettingsPlaceStore((s) => s.closed);
  useEffect(() => {
    if (closed > 0) nav.setSearchQuery('');
  }, [closed]);

  const secretScopes = useSecretHealthStore(useShallow((s) => s.failures.map((failure) => failure.scope)));
  const alertCategories = useMemo(
    () => new Set<string>(secretScopes.map((scope) => SECRET_SCOPE_META[scope].category)),
    [secretScopes],
  );

  const setView = useAppStore((s) => s.setView);

  const searchInput = (
    <ToolbarSearchInput
      dialogFocus
      large={asList}
      ref={nav.searchInputRef}
      value={nav.searchQuery}
      onChange={(query) => {
        nav.setSearchQuery(query);
        if (query && page !== 'settings') setView('settings');
      }}
      placeholder={t('settings.search.placeholder')}
      clearLabel={t('settings.search.clear')}
    />
  );

  const activeNavKey = page === 'settings' ? (nav.isSearching ? '' : nav.activeCategory) : page;
  const firstNavKey = nav.navCategoryDefs[0]?.id ?? '';
  const tabbableNavKey = activeNavKey || firstNavKey;
  const navDivider = compactNav ? <Divider orientation="vertical" my={6} mx={4} /> : <Divider my={4} />;
  const navEntries = (
    <>
      {nav.navCategoryDefs.map((cat) => (
        <React.Fragment key={cat.id}>
          {cat.id === APP_CATEGORIES_START && navDivider}
          <NavItem
            tabbable={tabbableNavKey === cat.id}
            icon={cat.icon}
            label={cat.label}
            active={page === 'settings' && !nav.isSearching && nav.activeCategory === cat.id}
            hasMatch={nav.isSearching && nav.showCategory(cat.id)}
            alert={alertCategories.has(cat.id)}
            tab={compactNav}
            onClick={() => { nav.setSearchQuery(''); nav.setActiveCategory(cat.id); setView('settings'); }}
          />
        </React.Fragment>
      ))}
      {}
      {navDivider}
      <NavItem
        icon={<ScrollText size={14} />}
        label={t('nav.logs')}
        tabbable={tabbableNavKey === 'logs'}
        active={page === 'logs'}
        hasMatch={false}
        tab={compactNav}
        onClick={() => { nav.setSearchQuery(''); setView('logs'); }}
      />
      <NavItem
        icon={<Info size={14} />}
        label={t('nav.about')}
        tabbable={tabbableNavKey === 'about'}
        active={page === 'about'}
        hasMatch={false}
        notice={hasUpdate}
        tab={compactNav}
        onClick={() => { nav.setSearchQuery(''); setView('about'); }}
      />
    </>
  );

  const openPage = (name: string, go: () => void): void => {
    nav.setSearchQuery('');
    go();
    setPlace(name);
  };
  const appStart = nav.navCategoryDefs.findIndex((cat) => cat.id === APP_CATEGORIES_START);
  const navList = asList && (
    <Stack component="nav" aria-label={t('a11y.c.settingsNav')} className={placeStyles.list} gap="lg" px={16} pt={4} pb="calc(2rem + var(--safe-bottom, 0px))" style={{ overflowY: 'auto' }}>
      {[nav.navCategoryDefs.slice(0, appStart), nav.navCategoryDefs.slice(appStart)].map((cats) => (
        <ListCard key={cats[0]?.id}>
          {}
          {cats.filter((cat) => cat.id !== 'shortcuts' || !isWebClient()).map((cat) => (
            <ListRow
              key={cat.id}
              data-settings-page={cat.id}
              kind="page"
              icon={React.cloneElement(cat.icon, { size: 20 })}
              label={cat.label}
              value={alertCategories.has(cat.id) ? <AlertDot tone="error" /> : undefined}
              onClick={() => openPage(cat.label, () => { nav.setActiveCategory(cat.id); setView('settings'); })}
            />
          ))}
        </ListCard>
      ))}
      <ListCard>
        <ListRow kind="page" data-settings-page="logs" icon={<ScrollText size={20} />} label={t('nav.logs')} onClick={() => openPage(t('nav.logs'), () => setView('logs'))} />
        <ListRow
          kind="page"
          data-settings-page="about"
          icon={<Info size={20} />}
          label={t('nav.about')}
          value={hasUpdate ? <AlertDot tone="warning" /> : undefined}
          onClick={() => openPage(t('nav.about'), () => setView('about'))}
        />
      </ListCard>
    </Stack>
  );

  return (
    <Flex ref={rootRef} flex={1} bg="var(--mantine-color-body)" style={{ overflow: 'hidden' }}>
      <LocaleRefreshOnShow refresh={refreshLocales} />

      {!compactNav && !asList && (
        <Stack
          gap={0}
          component="nav"
          aria-label={t('a11y.c.settingsNav')}
          w={240}
          miw={160}
          bg="var(--mantine-color-default)"
          style={{ borderRight: '1px solid var(--mantine-color-default-border)', overflow: 'hidden', flexShrink: 0 }}
        >
          {}
          <PanelToolbar withBottomBorder={false}>{searchInput}</PanelToolbar>
          <Box px="8px" py="8px" flex={1} style={{ overflowY: 'auto', minHeight: 0 }}>
            <Stack gap={4} onKeyDown={(e) => handleRovingKey(e, NAV_ITEM_SELECTOR, 'vertical')}>{navEntries}</Stack>
          </Box>
        </Stack>
      )}

      <Stack flex={1} gap={0} miw={0} style={{ overflow: 'hidden' }}>
      {compactNav && !asList && (
        <>
          <PanelToolbar withBottomBorder={false}>{searchInput}</PanelToolbar>
          <SettingsTabStrip activeKey={activeNavKey} label={t('a11y.c.settingsNav')}>
            {navEntries}
          </SettingsTabStrip>
        </>
      )}
      {}
      <Box ref={frameRef} className={asList ? placeStyles.frame : undefined} data-place={nav.isSearching ? 'search' : onList ? 'list' : 'page'} data-over-page={cameFromPage || undefined} style={asList ? undefined : { display: 'contents' }}>
      {asList && <PanelToolbar withBottomBorder={false} px={16} className={placeStyles.search}>{searchInput}</PanelToolbar>}
      {navList}
      <Box className={asList ? placeStyles.page : undefined} style={asList ? undefined : { display: 'contents' }}>
      {}
      <Flex display={drawnPage === 'logs' ? 'flex' : 'none'} direction="column" flex={1} mih={0}>
        <LogPanel />
      </Flex>
      <Flex display={drawnPage === 'about' ? 'flex' : 'none'} flex={1} mih={0}>
        <AboutView />
      </Flex>
      {}
      <Box
        display={drawnPage === 'settings' ? 'block' : 'none'}
        flex={1}
        mih={0}
        ref={contentRef}
        p={asList ? '8px 16px calc(40px + var(--safe-bottom, 0px))' : '24px 20px 40px'}
        style={{ overflowY: 'auto', scrollbarGutter: 'stable' }}
      >
        {}
        <Box maw={720} mx="auto">
          {}
          {!nav.isSearching && !asList && (
            <Title order={1} fz="var(--font-size-3xl)" fw={700} c="var(--mantine-color-text)" mb={16}>
              {t(`settings.group.${nav.activeCategory}`)}
            </Title>
          )}
          <SettingsCategories nav={nav} onSettingsPage={onSettingsPage} onList={onList} />

          {nav.isSearching && !nav.navCategoryDefs.some((cat) => nav.showCategory(cat.id)) && (
            <EmptyState icon={Search} label={t('settings.search.empty')} />
          )}
          {!nav.isSearching && isWebClient() && PARTLY_AT_THE_COMPUTER.has(nav.activeCategory) && (
            <Text fz="var(--font-size-sm)" c="dimmed" lh={1.45} mt={4} px={16}>{t('web.settings.partly')}</Text>
          )}
        </Box>
      </Box>
      </Box>
      </Box>
      </Stack>
    </Flex>
  );
};
