import React, { useMemo, useRef, useState } from 'react';
import { Box, Flex, Stack, Text, UnstyledButton } from '@mantine/core';
import { useShallow } from 'zustand/react/shallow';
import { Menu } from '../../components/AppMenu';
import { MessageSquare, PanelLeftClose, Pencil, Search, SquarePen, Trash } from 'lucide-react';
import type { MemberHome, PersonConversation } from '../../../../shared/people';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { ContextMenuPortal, type MenuAnchor } from '../../components/ContextMenuPortal';
import { DangerMenuItem } from '../../components/DangerMenuItem';
import { EmptyState } from '../../components/EmptyState';
import { SIDEBAR_ICON, ToolbarIconButton } from '../../components/PanelToolbar';
import { RenameInput } from '../../components/RenameInput';
import { RowMoreButton } from '../../components/RowMoreButton';
import { SidebarActionRow } from '../../components/SidebarActionRow';
import { SidebarFoot } from '../../components/SidebarDock';
import { SidebarRail } from '../../components/SidebarRail';
import { SidebarResizeHandle } from '../../components/SidebarResizeHandle';
import { SidebarTop } from '../../components/SidebarTop';
import { SIDEBAR_EDGE } from '../../components/ViewNav';
import { WebDialog } from '../../components/WebDialog';
import rows from '../../components/Sidebar.module.css';
import { sidebarWidthCss } from '../../components/sidebarWidth';
import { providerIconFor } from '../../config/providerIcons';
import { useNarrowWindow } from '../../hooks/useNarrowWindow';
import { useScrollEdgeFade } from '../../hooks/useScrollEdgeFade';
import { showAppNotice } from '../../hooks/useUiNotifications';
import { useAppStore } from '../../store/appStore';
import { useI18nStore } from '../../store/i18nStore';
import { useSidebarDrawerStore } from '../../store/sidebarDrawerStore';
import { useSidebarLayoutStore } from '../../store/sidebarLayoutStore';
import { signOut } from '../webSession';
import { memberApi } from './memberApi';
import { MemberMenu } from './MemberMenu';
import { MemberSearch } from './MemberSearch';
import { openConversation, useMemberStore } from './memberStore';

type Asking = { what: 'leave' } | { what: 'delete'; conversation: PersonConversation } | null;

export function MemberSidebar({ home }: { home: MemberHome }): React.ReactElement {
  const t = useI18nStore((s) => s.t);
  const open = useMemberStore((s) => s.open);
  const [menu, setMenu] = useState<{ at: MenuAnchor; conversation: PersonConversation } | null>(null);
  const [editing, setEditing] = useState<{ id: string; title: string } | null>(null);
  const [asking, setAsking] = useState<Asking>(null);
  const [searching, setSearching] = useState(false);
  const narrow = useNarrowWindow();
  const closeDrawer = useSidebarDrawerStore((s) => s.close);
  const { width, storedCollapsed, setCollapsed } = useSidebarLayoutStore(useShallow((s) => ({
    width: s.width, storedCollapsed: s.collapsed, setCollapsed: s.setCollapsed,
  })));
  const collapsed = storedCollapsed && !narrow;
  const pane = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const fade = useScrollEdgeFade(list, collapsed);
  const models = useAppStore((s) => s.byokModels);
  const marks = useMemo(
    () => new Map(home.conversations.map(({ provider }) => [provider, providerIconFor(provider, models, '')])),
    [home.conversations, models],
  );

  const change = async (done: Promise<boolean>): Promise<void> => {
    if (!await done.catch(() => false)) showAppNotice({ message: t('web.member.notChanged'), level: 'warning' });
  };
  const rename = (): void => {
    const was = home.conversations.find(({ id }) => id === editing?.id);
    const title = editing?.title.trim() ?? '';
    setEditing(null);
    if (was && title && title !== was.title) void change(memberApi.rename(was.id, title));
  };

  const startNew = (): void => { void openConversation(null); };
  const search = (): void => setSearching(true);
  const searchButton = <ToolbarIconButton icon={Search} label={t('sidebar.search.tooltip')} onClick={search} aria-haspopup="dialog" />;
  const signOutMenu = (variant: 'row' | 'icon'): React.ReactElement => (
    <MemberMenu name={home.name} variant={variant} onSignOut={() => setAsking({ what: 'leave' })} />
  );

  const resizeHandle = narrow ? null : (
    <SidebarResizeHandle pane={pane} folded={collapsed} onFold={setCollapsed} label={t('a11y.c.chatSidebar')} />
  );

  const dialogs = (
    <>
      <MemberSearch opened={searching} onClose={() => setSearching(false)} conversations={home.conversations} />
      <WebDialog
        open={asking?.what === 'delete'}
        title={t('web.member.deleteTitle')}
        description={fillTemplate(t('web.member.deleteBody'), { title: asking?.what === 'delete' ? asking.conversation.title : '' })}
        confirmText={t('common.delete')}
        cancelText={t('dialog.cancel')}
        danger
        onConfirm={() => {
          if (asking?.what === 'delete') void change(memberApi.remove(asking.conversation.id));
          setAsking(null);
        }}
        onCancel={() => setAsking(null)}
      />
      <WebDialog
        open={asking?.what === 'leave'}
        title={t('web.signOut.title')}
        description={t('web.member.signOutBody')}
        confirmText={t('web.signOut')}
        cancelText={t('dialog.cancel')}
        onConfirm={() => { setAsking(null); void signOut(); }}
        onCancel={() => setAsking(null)}
      />
    </>
  );

  if (collapsed) {
    return (
      <>
        <SidebarRail
          views={false}
          foot={signOutMenu('icon')}
          expandLabel={t('sidebar.expand')}
          navLabel={t('a11y.c.chatSidebar')}
          onExpand={() => setCollapsed(false)}
          extra={dialogs}
          action={<ToolbarIconButton icon={SquarePen} label={t('chat.new')} onClick={startNew} current={open === null} />}
        >
          {searchButton}
        </SidebarRail>
        {resizeHandle}
      </>
    );
  }

  return (
    <>
    <Stack
      component="nav"
      aria-label={t('a11y.c.chatSidebar')}
      data-region="sidebar"
      gap={0}
      ref={pane}
      w={sidebarWidthCss(width)}
      h="100%"
      bg="var(--panel-bg)"
      style={{ flexShrink: 0, borderRight: '1px solid var(--mantine-color-default-border)', overflow: 'hidden', position: 'relative' }}
    >
      <SidebarTop views={false} action={<SidebarActionRow icon={SquarePen} label={t('chat.new')} onClick={startNew} current={open === null} />}>
        {searchButton}
        <ToolbarIconButton icon={PanelLeftClose} label={t('sidebar.collapse')} onClick={narrow ? closeDrawer : () => setCollapsed(true)} />
      </SidebarTop>

      <Box ref={list} flex={1} py={6} className={fade} style={{ overflowY: 'auto' }}>
        {home.conversations.length === 0 && <EmptyState icon={MessageSquare} label={t('web.member.empty')} />}
        {home.conversations.map((conversation) => {
          const { id, title, provider } = conversation;
          const selected = id === open;
          const renaming = editing?.id === id;
          const ProviderIcon = marks.get(provider) ?? MessageSquare;
          const mark = (
            <Box className={rows.providerMark} data-selected={String(selected)} role="img" aria-label={provider}>
              <ProviderIcon size={SIDEBAR_ICON} />
            </Box>
          );
          const showMenu = (at: MenuAnchor): void => setMenu((now) => (now?.conversation.id === id ? null : { at, conversation }));
          return (
            <Box key={id} px={SIDEBAR_EDGE} py={2}>
              <Box
                className={rows.fileItem}
                data-selected={String(selected)}
                data-editing={String(renaming)}
                data-menu-open={menu?.conversation.id === id || undefined}
                onClick={() => { if (!renaming) void openConversation(id); }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  showMenu({ x: event.clientX, y: event.clientY });
                }}
              >
                {renaming ? (
                  <Flex align="center" gap={8} miw={0}>
                    {mark}
                    <RenameInput
                      autoFocus
                      aria-label={t('web.member.rename')}
                      value={editing.title}
                      onChange={(next) => setEditing({ id, title: next })}
                      ai={null}
                      commitOnBlur
                      onCommit={rename}
                      onCancel={() => setEditing(null)}
                      tone="accent"
                      size="xs"
                      style={{ flex: 1, minWidth: 0 }}
                    />
                  </Flex>
                ) : (
                  <>
                    <UnstyledButton w="100%" display="flex" aria-current={selected || undefined} style={{ alignItems: 'center', gap: 8 }}>
                      {mark}
                      <Text component="span" fz="var(--font-size-base)" className={rows.preview}>{title || '...'}</Text>
                    </UnstyledButton>
                    <RowMoreButton
                      label={t('common.moreActions')}
                      menuOpen={menu?.conversation.id === id}
                      onOpen={showMenu}
                      className={rows.rowMore}
                    />
                  </>
                )}
              </Box>
            </Box>
          );
        })}
      </Box>

      <SidebarFoot
        action={{ icon: SquarePen, label: t('chat.new'), onClick: startNew }}
        search={{ label: t('sidebar.search.tooltip'), onClick: search }}
        selecting={false}
        own={{ row: signOutMenu('row'), button: signOutMenu('icon') }}
      />

      <ContextMenuPortal position={menu?.at ?? null} onClose={() => setMenu(null)} title={menu?.conversation.title}>
        <Menu.Item
          leftSection={<Pencil size={13} />}
          onClick={() => {
            if (menu) setEditing({ id: menu.conversation.id, title: menu.conversation.title });
            setMenu(null);
          }}
        >
          {t('web.member.rename')}
        </Menu.Item>
        <DangerMenuItem
          leftSection={<Trash size={13} />}
          onClick={() => {
            if (menu) setAsking({ what: 'delete', conversation: menu.conversation });
            setMenu(null);
          }}
        >
          {t('common.delete')}
        </DangerMenuItem>
      </ContextMenuPortal>

      {dialogs}
    </Stack>
    {resizeHandle}
    </>
  );
}
