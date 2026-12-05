import React from 'react';
import { Center } from '@mantine/core';
import type { FlowTemplate } from './examples';
import { SKILL_ICON } from './skills';
import classes from './TemplateIcon.module.css';

interface TemplateIconProps {
  template: FlowTemplate;
  size: number;
}

export const TemplateIcon: React.FC<TemplateIconProps> = ({ template, size }) => {
  const Override = template.icon;
  return (
    <Center
      w={size}
      h={size}
      className={classes.chip}
      style={{
        '--tpl-bg': `var(--mantine-color-${template.hue}-light)`,
        '--tpl-fg-dark': `var(--mantine-color-${template.hue}-4)`,
        '--tpl-fg-light': `var(--mantine-color-${template.hue}-light-color)`,
      } as React.CSSProperties}
    >
      {Override ? <Override size={14} /> : SKILL_ICON[template.primarySkill]}
    </Center>
  );
};
