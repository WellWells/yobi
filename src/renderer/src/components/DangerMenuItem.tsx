import { Menu } from '@mantine/core';
import type { MenuItemProps } from '@mantine/core';
import type { ComponentPropsWithoutRef } from 'react';

type DangerMenuItemProps = Omit<MenuItemProps, 'color' | 'c'>
  & Omit<ComponentPropsWithoutRef<'button'>, keyof MenuItemProps | 'color'>;

export function DangerMenuItem(props: DangerMenuItemProps) {
  return <Menu.Item {...props} data-danger />;
}
