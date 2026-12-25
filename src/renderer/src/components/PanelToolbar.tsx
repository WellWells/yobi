import React from 'react';
import { ActionIcon, Box, Group, Tooltip } from '@mantine/core';
import { Search, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { AppTextInput } from './AppTextInput';
import { MIN_TARGET_PX } from './a11y';
import { useHandheld } from '../hooks/useHandheld';
import { useResolvedCombo } from '../store/shortcutStore';
import { comboLabel } from '../../../shared/shortcuts';
import { isMac } from '../utils/keyLabels';
import { worksByFinger } from '../utils/touch';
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

export const CaptionStrip: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const handheld = useHandheld();
  if (!children) return <Box {...CAPTION_ROW} h={TOP_ROW_HEIGHT} style={{ flexShrink: 0 }} />;
  const row = handheld ? HANDHELD_ROW : { h: TOP_ROW_HEIGHT, gap: 6, pl: captionPad('left', 'left', 8) };
  return <Group {...CAPTION_ROW} {...row} wrap="nowrap" style={{ flexShrink: 0 }}>{children}</Group>;
};

export const HANDHELD_ROW = { mih: 56, px: 14, py: 4, gap: 8 } as const;

export interface ToolbarButtonLook {
  box: number;
  icon: number;
  color?: string;
  round?: boolean;
}

export const TOOLBAR_BUTTON: ToolbarButtonLook = { box: 30, icon: 15 };

export const SIDEBAR_ICON = 18;
const SIDEBAR_COLOR = 'var(--mantine-color-text)';
export const SIDEBAR_BUTTON: ToolbarButtonLook = { box: 30, icon: SIDEBAR_ICON, color: SIDEBAR_COLOR };
export const RAIL_BUTTON: ToolbarButtonLook = { box: 36, icon: SIDEBAR_ICON, color: SIDEBAR_COLOR };
export const ROUND_BUTTON: ToolbarButtonLook = { box: 40, icon: SIDEBAR_ICON, color: SIDEBAR_COLOR, round: true };
export const ROUND_FILL = { bg: 'var(--mantine-color-bg-tertiary)', bd: 0 } as const;
export const SIDEBAR_CHEVRON: ToolbarButtonLook = { box: 30, icon: 15, color: 'var(--text-muted)' };

const ToolbarButtonContext = React.createContext<ToolbarButtonLook>(TOOLBAR_BUTTON);

export const ToolbarButtonLookProvider: React.FC<{ look: ToolbarButtonLook; children: React.ReactNode }> = ({ look, children }) => (
  <ToolbarButtonContext.Provider value={look}>{children}</ToolbarButtonContext.Provider>
);

export function useToolbarButtonLook(): ToolbarButtonLook {
  return React.useContext(ToolbarButtonContext);
}

export interface ToolbarIconButtonProps {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  current?: boolean;
}

export const ToolbarIconButton = React.forwardRef<
  HTMLButtonElement,
  ToolbarIconButtonProps & Omit<React.ComponentPropsWithoutRef<'button'>, keyof ToolbarIconButtonProps | 'color' | 'style'>
>(({ icon: Icon, label, onClick, disabled, active, current, ...rest }, ref) => {
  const look = useToolbarButtonLook();
  return (
    <Tooltip label={label} position="bottom">
      <ActionIcon
        ref={ref}
        {...rest}
        variant={active || current ? 'light' : look.round ? 'default' : 'subtle'}
        {...(look.round && !active && !current ? ROUND_FILL : {})}
        size={look.box}
        radius={look.round ? 'xl' : 'sm'}
        c={active || current || disabled ? undefined : look.color}
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        aria-pressed={active}
        aria-current={current ? 'page' : undefined}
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
  large?: boolean;
}

export const ToolbarSearchInput = React.forwardRef<HTMLInputElement, ToolbarSearchInputProps>(({
  value, onChange, placeholder, clearLabel, flex = 1, miw, onKeyDown, dialogFocus, large = false,
}, ref) => (
  <AppTextInput
    ref={ref}
    data-autofocus={(dialogFocus && !worksByFinger()) || undefined}
    flex={flex}
    miw={miw}
    value={value}
    onChange={(event) => onChange(event.currentTarget.value)}
    onKeyDown={onKeyDown}
    aria-label={placeholder}
    placeholder={placeholder}
    tone="tertiary"
    size={large ? 'md' : 'xs'}
    radius={large ? 'xl' : 'sm'}
    leftSection={<Search size={large ? 18 : 13} />}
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
