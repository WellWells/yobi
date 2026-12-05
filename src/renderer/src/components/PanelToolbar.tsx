import React from 'react';
import { ActionIcon, Box, Group, Tooltip } from '@mantine/core';
import { Search, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { AppTextInput } from './AppTextInput';
import { MIN_TARGET_PX } from './a11y';
import { useResolvedCombo } from '../store/shortcutStore';
import { comboLabel } from '../../../shared/shortcuts';
import { isMac } from '../utils/keyLabels';
import { CAPTION_ROW, captionPad, type CaptionEdge } from './titlebar/constants';

export const PANEL_TOOLBAR_PY = 8;

export const TOP_ROW_HEIGHT = PANEL_TOOLBAR_PY * 2 + 30;

export interface PanelToolbarProps {
  children?: React.ReactNode;
  px?: number;
  py?: string | number;
  gap?: number;
  withBottomBorder?: boolean;
  justify?: React.ComponentProps<typeof Group>['justify'];
  caption?: CaptionEdge;
  className?: string;
}

export const PanelToolbar: React.FC<PanelToolbarProps> = ({
  children,
  px = 10,
  py = PANEL_TOOLBAR_PY,
  gap = 8,
  withBottomBorder = true,
  justify = 'space-between',
  caption,
  className,
}) => (
  <Group
    {...(caption ? CAPTION_ROW : undefined)}
    className={className}
    wrap="nowrap"
    gap={gap}
    pl={captionPad(caption, 'left', px)}
    pr={captionPad(caption, 'right', px)}
    py={py}
    mih={caption ? TOP_ROW_HEIGHT + (withBottomBorder ? 1 : 0) : undefined}
    justify={justify}
    style={{
      borderBottom: withBottomBorder ? '1px solid var(--mantine-color-default-border)' : undefined,
      flexShrink: 0,
    }}
  >
    {children}
  </Group>
);

export const CaptionStrip: React.FC<{ children?: React.ReactNode }> = ({ children }) => (children
  ? (
    <Group {...CAPTION_ROW} h={TOP_ROW_HEIGHT} wrap="nowrap" gap={6} pl={captionPad('left', 'left', 8)} style={{ flexShrink: 0 }}>
      {children}
    </Group>
  )
  : <Box {...CAPTION_ROW} h={TOP_ROW_HEIGHT} style={{ flexShrink: 0 }} />);

export interface ToolbarButtonLook {
  box: number;
  icon: number;
  color?: string;
}

const TOOLBAR_BUTTON: ToolbarButtonLook = { box: 30, icon: 15 };

export const SIDEBAR_ICON = 18;
const SIDEBAR_COLOR = 'var(--mantine-color-text)';
export const SIDEBAR_BUTTON: ToolbarButtonLook = { box: 30, icon: SIDEBAR_ICON, color: SIDEBAR_COLOR };
export const RAIL_BUTTON: ToolbarButtonLook = { box: 36, icon: SIDEBAR_ICON, color: SIDEBAR_COLOR };
export const SIDEBAR_CHEVRON: ToolbarButtonLook = { box: 30, icon: 15, color: 'var(--text-muted)' };

const ToolbarButtonContext = React.createContext<ToolbarButtonLook>(TOOLBAR_BUTTON);

export const ToolbarButtonLookProvider: React.FC<{ look: ToolbarButtonLook; children: React.ReactNode }> = ({ look, children }) => (
  <ToolbarButtonContext.Provider value={look}>{children}</ToolbarButtonContext.Provider>
);

export interface ToolbarIconButtonProps {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
}

export const ToolbarIconButton = React.forwardRef<
  HTMLButtonElement,
  ToolbarIconButtonProps & Omit<React.ComponentPropsWithoutRef<'button'>, keyof ToolbarIconButtonProps | 'color' | 'style'>
>(({ icon: Icon, label, onClick, disabled, active, ...rest }, ref) => {
  const look = React.useContext(ToolbarButtonContext);
  return (
    <Tooltip label={label} position="bottom">
      <ActionIcon
        ref={ref}
        {...rest}
        variant={active ? 'light' : 'subtle'}
        size={look.box}
        radius="sm"
        c={active || disabled ? undefined : look.color}
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        aria-pressed={active}
      >
        <Icon size={look.icon} />
      </ActionIcon>
    </Tooltip>
  );
});

ToolbarIconButton.displayName = 'ToolbarIconButton';

export interface ToolbarSearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  clearLabel: string;
  flex?: React.CSSProperties['flex'];
  miw?: number;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
  dialogFocus?: boolean;
}

export const ToolbarSearchInput = React.forwardRef<HTMLInputElement, ToolbarSearchInputProps>(({
  value, onChange, placeholder, clearLabel, flex = 1, miw, onKeyDown, dialogFocus,
}, ref) => (
  <AppTextInput
    ref={ref}
    data-autofocus={dialogFocus || undefined}
    flex={flex}
    miw={miw}
    value={value}
    onChange={(event) => onChange(event.currentTarget.value)}
    onKeyDown={onKeyDown}
    aria-label={placeholder}
    placeholder={placeholder}
    tone="tertiary"
    size="xs"
    radius="sm"
    leftSection={<Search size={13} />}
    rightSection={value ? (
      <ActionIcon variant="subtle" size={MIN_TARGET_PX} onClick={() => onChange('')} aria-label={clearLabel}>
        <X size={12} />
      </ActionIcon>
    ) : null}
  />
));

ToolbarSearchInput.displayName = 'ToolbarSearchInput';

export interface ToolbarSearchButtonProps {
  label: string;
  onClick: () => void;
}

export const ToolbarSearchButton: React.FC<ToolbarSearchButtonProps> = ({ label, onClick }) => {
  const keys = comboLabel(useResolvedCombo('nav.quickSwitch'), isMac);
  return (
    <ToolbarIconButton
      icon={Search}
      label={keys ? `${label} (${keys})` : label}
      onClick={onClick}
      aria-haspopup="dialog"
    />
  );
};
