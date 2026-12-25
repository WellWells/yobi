import React, { createContext, use, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Box, Menu as MantineMenu, useProps } from '@mantine/core';
import type { MenuDropdownProps, MenuProps, MenuSubDropdownProps, MenuSubItemProps, MenuSubProps, MenuSubTargetProps, MenuTargetProps } from '@mantine/core';
import { useUncontrolled } from '@mantine/hooks';
import { ChevronRight } from 'lucide-react';
import { useBackCloses } from '../hooks/useBackCloses';
import { useHandheld } from '../hooks/useHandheld';
import { useI18nStore } from '../store/i18nStore';
import { BottomSheet } from './BottomSheet';
import { SheetPage, SheetPages, useLingering } from './SheetPages';
import styles from './AppMenu.module.css';

interface Page {
  id: string;
  title: string;
}

interface Sheet {
  opened: boolean;
  close: () => void;
  pages: readonly Page[];
  enter: (page: Page) => void;
  leave: (id: string) => void;
  clear: () => void;
  place: HTMLElement | null;
  setPlace: (place: HTMLElement | null) => void;
  pointed: boolean;
  picking: React.RefObject<string | null>;
}

export const SUBMENU_CLOSE_DELAY_MS = 200;

const SheetContext = createContext<Sheet | null>(null);
const SubContext = createContext<{ id: string; enter: (title: string) => void; opened: boolean } | null>(null);

const Root: React.FC<MenuProps> = (given) => {
  const { children, ...props } = useProps('Menu', null, given);
  const handheld = useHandheld();
  const { onClose, trigger, disabled } = props;
  const [opened, setOpened] = useUncontrolled({ value: props.opened, defaultValue: props.defaultOpened, finalValue: false, onChange: props.onChange });
  const [pages, setPages] = useState<readonly Page[]>([]);
  const [place, setPlace] = useState<HTMLElement | null>(null);
  const picking = useRef<string | null>(null);
  const close = useCallback(() => {
    setOpened(false);
    onClose?.();
  }, [setOpened, onClose]);
  const enter = useCallback((page: Page) => setPages((now) => (now.some(({ id }) => id === page.id) ? now : [...now, page])), []);
  const leave = useCallback((id: string) => setPages((now) => {
    const at = now.findIndex((page) => page.id === id);
    return at < 0 ? now : now.slice(0, at);
  }), []);
  const clear = useCallback(() => setPages([]), []);
  const [before, setBefore] = useState(opened);
  if (before !== opened) {
    setBefore(opened);
    if (opened) clear();
  }
  const pointed = trigger === 'hover';
  const toggled = (next: boolean): void => {
    if (next) setOpened(!disabled);
    else if (picking.current !== null) leave(picking.current);
    else close();
  };
  const sheet = useMemo(
    () => (handheld ? { opened: opened && !pointed && !disabled, close, pages, enter, leave, clear, place, setPlace, pointed, picking } : null),
    [handheld, opened, disabled, close, pages, enter, leave, clear, place, pointed],
  );
  return (
    <SheetContext value={sheet}>
      <MantineMenu
        {...props}
        defaultOpened={undefined}
        opened={opened}
        onChange={setOpened}
        {...(handheld ? { trigger: 'click' as const, closeOnClickOutside: false, trapFocus: false, menuItemTabIndex: 0 as const, onChange: toggled, onClose: undefined } : {})}
      >
        {children}
      </MantineMenu>
    </SheetContext>
  );
};

const Target: React.FC<MenuTargetProps> = (props) => (
  use(SheetContext)?.pointed ? <>{props.children}</> : <MantineMenu.Target {...props} />
);

const OWN: React.DOMAttributes<HTMLElement> = Object.fromEntries(
  ['onClick', 'onContextMenu', 'onDoubleClick', 'onKeyDown', 'onMouseDown', 'onPointerDown', 'onTouchStart']
    .map((name) => [name, (event: React.SyntheticEvent) => event.stopPropagation()]),
);

type DropdownProps = MenuDropdownProps & Omit<React.ComponentPropsWithoutRef<'div'>, keyof MenuDropdownProps> & {
  ref?: React.Ref<HTMLDivElement>;
  title?: string;
};

const Dropdown: React.FC<DropdownProps> = ({ title, ...props }) => {
  const sheet = use(SheetContext);
  return sheet ? <SheetDropdown sheet={sheet} title={title} menuRef={props.ref}>{props.children}</SheetDropdown> : <MantineMenu.Dropdown {...props} />;
};

const SheetDropdown: React.FC<{ sheet: Sheet; title?: string; menuRef?: React.Ref<HTMLDivElement>; children: React.ReactNode }> = ({ sheet, title, menuRef, children }) => {
  const t = useI18nStore((s) => s.t);
  const { opened, close, pages, leave, clear } = sheet;
  const last = useRef({ title, children });
  if (opened) last.current = { title, children };
  const page = pages.at(-1);
  return (
    <Box display="contents" {...OWN}>
      <BottomSheet
        opened={opened}
        onClose={close}
        onClosed={clear}
        title={page?.title ?? last.current.title ?? t('common.moreActions')}
        onBack={page ? () => leave(page.id) : undefined}
        menu
      >
        <MenuPages sheet={sheet} page={page?.id} menuRef={menuRef}>{last.current.children}</MenuPages>
      </BottomSheet>
    </Box>
  );
};

const MenuPages: React.FC<{ sheet: Sheet; page: string | undefined; menuRef?: React.Ref<HTMLDivElement>; children: React.ReactNode }> = ({ sheet, page, menuRef, children }) => {
  return (
    <SheetPages ref={sheet.setPlace} inert={!sheet.opened}>
      <SheetPage
        ref={menuRef}
        role="menu"
        data-menu-dropdown=""
        className={styles.page}
        away={page !== undefined}
        onClickCapture={() => { sheet.picking.current = null; }}
      >
        {children}
      </SheetPage>
    </SheetPages>
  );
};

const Sub: React.FC<MenuSubProps> = (props) => (
  use(SheetContext) ? <SheetSub>{props.children}</SheetSub> : <MantineMenu.Sub closeDelay={SUBMENU_CLOSE_DELAY_MS} {...props} />
);

const SheetSub: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const sheet = use(SheetContext);
  const id = useId();
  const enter = sheet?.enter;
  const leave = sheet?.leave;
  useEffect(() => () => leave?.(id), [id, leave]);
  const opened = sheet?.pages.some((page) => page.id === id) ?? false;
  const sub = useMemo(() => ({ id, opened, enter: (title: string) => enter?.({ id, title }) }), [id, opened, enter]);
  return <SubContext value={sub}>{children}</SubContext>;
};

const SubTarget: React.FC<MenuSubTargetProps> = (props) => (
  use(SheetContext) ? <>{props.children}</> : <MantineMenu.Sub.Target {...props} />
);

type SubItemProps = MenuSubItemProps & Omit<React.ComponentPropsWithoutRef<'button'>, keyof MenuSubItemProps | 'color'> & { ref?: React.Ref<HTMLButtonElement> };

function nameOf(row: Element): string {
  const words = document.createTreeWalker(row.querySelector('[data-menu-item-label]') ?? row, NodeFilter.SHOW_TEXT);
  while (words.nextNode()) {
    const said = words.currentNode.textContent?.trim();
    if (said) return said;
  }
  return '';
}

const SubItem: React.FC<SubItemProps> = (props) => {
  const sub = use(SubContext);
  if (!use(SheetContext) || !sub) return <MantineMenu.Sub.Item {...props} />;
  const { closeMenuOnClick: _close, rightSection, onClick: _choose, ...rest } = props;
  return (
    <MantineMenu.Item
      {...rest}
      closeMenuOnClick={false}
      rightSection={<>{rightSection}<ChevronRight size={16} color="var(--text-muted)" aria-hidden /></>}
      onClick={(event) => sub.enter(nameOf(event.currentTarget))}
    />
  );
};

type SubDropdownProps = MenuSubDropdownProps & Omit<React.ComponentPropsWithoutRef<'div'>, keyof MenuSubDropdownProps> & {
  ref?: React.Ref<HTMLDivElement>;
  backAfterPick?: boolean;
};

const SubDropdown: React.FC<SubDropdownProps> = ({ backAfterPick = false, ...props }) => {
  const sheet = use(SheetContext);
  const sub = use(SubContext);
  const drawn = useLingering(sub?.opened ?? false);
  if (!sheet || !sub) return <MantineMenu.Sub.Dropdown {...props} />;
  if (!drawn || !sheet.place) return null;
  return createPortal(<DeeperPage sheet={sheet} id={sub.id} leaving={!sub.opened} backAfterPick={backAfterPick} pageRef={props.ref}>{props.children}</DeeperPage>, sheet.place);
};

interface DeeperPageProps {
  sheet: Sheet;
  id: string;
  leaving: boolean;
  backAfterPick: boolean;
  pageRef?: React.Ref<HTMLDivElement>;
  children: React.ReactNode;
}

const DeeperPage: React.FC<DeeperPageProps> = ({ sheet, id, leaving, backAfterPick, pageRef, children }) => {
  useBackCloses(sheet.opened && !leaving, () => sheet.leave(id));
  return (
    <SheetPage
      ref={pageRef}
      role="menu"
      data-menu-dropdown=""
      className={styles.page}
      deeper
      away={!leaving && sheet.pages.at(-1)?.id !== id}
      leaving={leaving}
      {...(backAfterPick ? { onClickCapture: () => { sheet.picking.current = id; }, onClick: () => { sheet.picking.current = null; } } : {})}
    >
      {children}
    </SheetPage>
  );
};

interface AppMenu extends React.FC<MenuProps>, Pick<typeof MantineMenu, 'Item' | 'Label' | 'Divider' | 'Search' | 'CheckboxItem' | 'RadioItem' | 'RadioGroup'> {
  Target: typeof Target;
  Dropdown: typeof Dropdown;
  Sub: typeof Sub & { Target: typeof SubTarget; Item: typeof SubItem; Dropdown: typeof SubDropdown };
}

export const Menu: AppMenu = Object.assign(Root, {
  Target,
  Dropdown,
  Item: MantineMenu.Item,
  Label: MantineMenu.Label,
  Divider: MantineMenu.Divider,
  Search: MantineMenu.Search,
  CheckboxItem: MantineMenu.CheckboxItem,
  RadioItem: MantineMenu.RadioItem,
  RadioGroup: MantineMenu.RadioGroup,
  Sub: Object.assign(Sub, { Target: SubTarget, Item: SubItem, Dropdown: SubDropdown }),
});
