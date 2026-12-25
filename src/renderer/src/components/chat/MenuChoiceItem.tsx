import React from 'react';
import { Box, Group } from '@mantine/core';
import { Menu } from '../AppMenu';
import { ToggleSwitch } from '../ToggleSwitch';

const HIDE_INDICATOR = { itemIndicator: { display: 'none' } } as const;

interface MenuChoiceItemProps {
  kind: 'radio' | 'checkbox';
  checked: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  iconTop?: boolean;
  rightSection?: React.ReactNode;
  style?: React.CSSProperties;
  closeMenuOnClick?: boolean;
  onPointerEnter?: React.PointerEventHandler<HTMLElement>;
  onFocus?: React.FocusEventHandler<HTMLElement>;
  ref?: React.Ref<HTMLButtonElement>;
  children: React.ReactNode;
}

export function MenuChoiceItem({
  kind, checked, onClick, icon, iconTop = false, rightSection, style, closeMenuOnClick, onPointerEnter, onFocus, ref, children,
}: MenuChoiceItemProps): React.ReactElement {
  const content = (
    <Group gap="var(--mantine-spacing-xs)" wrap="nowrap" align={iconTop ? 'flex-start' : 'center'} data-menu-choice="">
      <Box display="flex" mt={iconTop ? 2 : 0} style={{ flexShrink: 0 }}>{icon}</Box>
      <Box flex={1} miw={0}>{children}</Box>
    </Group>
  );
  const shared = {
    ref,
    checked,
    onClick,
    onPointerEnter,
    onFocus,
    rightSection,
    style,
    styles: HIDE_INDICATOR,
    ...(closeMenuOnClick === undefined ? {} : { closeMenuOnClick }),
  };
  return kind === 'radio'
    ? <Menu.RadioItem {...shared} value="">{content}</Menu.RadioItem>
    : <Menu.CheckboxItem {...shared}>{content}</Menu.CheckboxItem>;
}

interface MenuSwitchItemProps {
  checked: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}

export function MenuSwitchItem({ checked, onClick, icon, label }: MenuSwitchItemProps): React.ReactElement {
  return (
    <MenuChoiceItem
      kind="checkbox"
      checked={checked}
      onClick={onClick}
      icon={icon}
      closeMenuOnClick={false}
      rightSection={(
        <Box aria-hidden="true" display="flex" style={{ pointerEvents: 'none' }}>
          <ToggleSwitch size="sm" checked={checked} onChange={() => {}} tabIndex={-1} aria-label={label} />
        </Box>
      )}
    >
      {label}
    </MenuChoiceItem>
  );
}
